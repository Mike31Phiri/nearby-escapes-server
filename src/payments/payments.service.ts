import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { BookingStatus, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DpoService } from './dpo.service';
import { AirtelMoneyService } from './airtel-money.service';
import { MtnMoneyService } from './mtn-money.service';
import { EskrowService } from './eskrow.service';
import { InitiatePaymentDto } from './dto/initiate-payment.dto';
import { PayBookingDto } from './dto/pay-booking.dto';
import { CreateTokenDto } from './dto/create-token.dto';
import {
  GatewayChargeResult,
  GatewayName,
  PaymentGateway,
} from './payment-gateway.types';
import { PackagesService } from '../packages/packages.service';
import {
  BOOKING_PAID_EVENT,
  PACKAGE_PAYMENT_FAILED_EVENT,
  PAYMENT_FAILED_EVENT,
  PAYMENT_LATE_EVENT,
  PAYMENT_REFUNDED_EVENT,
} from '../outbox/outbox.events';
import { BookingsService } from '../bookings/bookings.service';

const PROVIDER_ALIASES: Record<string, GatewayName> = {
  dpo: 'DPO',
  'dpo group': 'DPO',
  airtel: 'AIRTEL',
  'airtel money': 'AIRTEL',
  mtn: 'MTN',
  'mtn momo': 'MTN',
  'mtn money': 'MTN',
  'mtn mobile money': 'MTN',
  eskrow: 'ESKROW',
  escrow: 'ESKROW',
};

/** A booking in one of these states can no longer be confirmed. */
const CLOSED_BOOKING_STATUSES: BookingStatus[] = [
  'FAILED',
  'CANCELLED',
  'EXPIRED',
];

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private dpo: DpoService,
    private airtel: AirtelMoneyService,
    private mtn: MtnMoneyService,
    private eskrow: EskrowService,
    private packages: PackagesService,
    private bookings: BookingsService,
  ) {}

  createDpoPaymentToken(user: User, dto: CreateTokenDto) {
    return this.dpo.createPaymentToken(user, dto);
  }

  /**
   * Checks one DPO transaction with the gateway, then settles it through the
   * same callback path. A verified payment confirms the booking, writes the
   * notifications and the outbox row in one transaction.
   */
  async verifyDpoPayment(transToken: string, user: User) {
    const check = await this.dpo.verifyToken(transToken, user);
    if (check.completed) {
      await this.settleCallback({
        ...check.result,
        transToken,
        status: 'SUCCESSFUL',
        paymentMethod: check.result?.paymentMethod || check.result?.paymentType,
      });
      return {
        success: true,
        transToken,
        status: 'completed',
        bookingRef: check.bookingRef,
        ...check.result,
      };
    }
    await this.settleCallback({ ...check.result, transToken, status: 'FAILED' });
    return {
      success: false,
      transToken,
      status: 'failed',
      bookingRef: check.bookingRef,
      ...check.result,
    };
  }

  async handleDpoWebhook(payload: any) {
    await this.settleCallback(payload);
  }

  /**
   * POST /checkout. The booking already exists. The guest sends the payment
   * method and the mobile money number or account. A gateway gets only the
   * provider and sends the guest to its own page.
   */
  async payBooking(user: User, dto: PayBookingDto) {
    const idOrRef = dto.bookingId || dto.bookingRef;
    if (!idOrRef) {
      throw new BadRequestException('Send bookingId or bookingRef.');
    }

    const booking = await this.prisma.booking.findFirst({
      where: { OR: [{ id: idOrRef }, { bookingRef: idOrRef }] },
      include: { property: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const phone = dto.phone || booking.customerPhone || '';
    const name = dto.customerName || booking.customerName || user.name || '';
    const email = dto.customerEmail || booking.customerEmail || user.email;

    const result = await this.initiate(user, {
      provider: dto.provider,
      bookingRef: booking.bookingRef,
      amount: booking.amount,
      currency: booking.currency,
      customer: { name, phone, email },
      listing: {
        id: booking.property.id,
        name: booking.property.title,
        type: String(booking.property.type || '').toLowerCase(),
      },
      details: { guests: 1 },
      callbackUrl: dto.callbackUrl,
    } as any);

    return result;
  }

  /** Starts the payment on the gateway the guest chose. */
  async initiate(user: User, dto: InitiatePaymentDto) {
    const provider =
      PROVIDER_ALIASES[(dto.provider || '').trim().toLowerCase()];
    if (!provider) {
      throw new BadRequestException(
        'Choose a payment provider: dpo, airtel, mtn or eskrow.',
      );
    }

    // DPO creates the token, writes the payment row and returns the PayPage URL.
    if (provider === 'DPO') {
      return this.dpo.createPaymentToken(user, dto);
    }

    const target = await this.dpo.resolvePaymentTarget(user, dto.bookingRef);
    const callbackUrl =
      dto.callbackUrl ||
      `${this.config.get('NEXT_PUBLIC_APP_URL') || 'http://localhost:3000'}/checkout/confirmation`;
    const gateway = this.gatewayFor(provider);

    let result: GatewayChargeResult;
    try {
      result = await gateway.initiate({
        bookingRef: dto.bookingRef,
        amount: target.amount,
        currency: target.currency,
        customer: {
          name: dto.customer?.name || '',
          phone: dto.customer?.phone || '',
          email: dto.customer?.email || user.email,
        },
        callbackUrl,
      });
    } catch (err: unknown) {
      if (err instanceof BadRequestException) throw err;
      const message =
        err instanceof Error ? err.message : 'Unknown gateway error';
      this.logger.error(`${provider} initiation failed: ${message}`);
      throw new BadRequestException(
        `Payment initialization failed: ${message}`,
      );
    }

    // The gateway accepted the request. Save its reference in one transaction.
    await this.saveProviderRef(target, provider, result.providerRef);

    return {
      success: true,
      provider,
      providerRef: result.providerRef,
      paymentUrl: result.paymentUrl,
      bookingRef: dto.bookingRef,
      message: result.message,
    };
  }

  /**
   * Reads a provider callback. The provider body is settled in one
   * transaction. Duplicate callbacks find the payment PAID and change nothing.
   */
  async handleProviderCallback(
    providerName: string,
    payload: Record<string, any>,
  ) {
    const provider = PROVIDER_ALIASES[(providerName || '').toLowerCase()];
    if (!provider) {
      throw new BadRequestException('Unknown payment provider.');
    }

    const gateway = this.gatewayFor(provider);
    let parsed: ReturnType<PaymentGateway['parseCallback']>;
    try {
      parsed = gateway.parseCallback(payload ?? {});
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unknown callback error';
      throw new BadRequestException(message);
    }

    await this.settleCallback({
      ...payload,
      provider,
      transToken: parsed.providerRef,
      status: parsed.successful ? 'SUCCESSFUL' : 'FAILED',
      paymentMethod: parsed.method,
    });

    return { received: true, provider };
  }

  /**
   * One settlement path for every provider. A successful booking payment
   * writes the payment, the booking, the notification rows and the outbox row
   * in one transaction. If the booking already failed, the payment is marked
   * late. A failed payment writes the failed status and its notification.
   */
  async settleCallback(payload: any): Promise<void> {
    const { transToken, status } = payload || {};
    if (!transToken) throw new BadRequestException('Invalid webhook payload');

    const payment = await this.prisma.payment.findFirst({
      where: { providerRef: transToken },
    });

    if (!payment) {
      const packagePayment = await this.prisma.packagePayment.findFirst({
        where: { providerRef: transToken },
      });
      if (packagePayment) {
        await this.settlePackageCallback(packagePayment, payload);
        return;
      }
      this.logger.error(`Payment not found for token: ${transToken}`);
      return;
    }

    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const now = new Date();
    const method =
      payload.paymentMethod || payload.paymentType || payload.method || undefined;

    const outcome = await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      if (currentPayment.status === 'PAID') {
        return 'IGNORED' as const;
      }

      if (!isSuccessful) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            method,
            providerDetails: payload,
            paidAt: null,
          },
        });
        if (!currentPayment.bookingId) return 'FAILED' as const;
        const failedBooking = await tx.booking.findUnique({
          where: { id: currentPayment.bookingId },
          select: {
            bookingRef: true,
            guestId: true,
            property: { select: { title: true } },
          },
        });
        if (failedBooking) {
          await tx.notification.create({
            data: {
              userId: failedBooking.guestId,
              type: 'SYSTEM',
              title: `Payment attempt failed — ${failedBooking.bookingRef}`,
              description:
                'The payment was not completed. Your inventory hold stays active until the 10-minute booking window ends.',
              actionUrl: `/trips/${failedBooking.bookingRef}`,
              actionLabel: 'Retry Payment',
              metadata: { bookingRef: failedBooking.bookingRef },
            },
          });
        }
        await tx.outboxEvent.create({
          data: {
            eventType: PAYMENT_FAILED_EVENT,
            aggregateId: currentPayment.bookingId,
            payload: { bookingId: currentPayment.bookingId },
          },
        });
        return 'FAILED' as const;
      }

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'PAID',
          method,
          providerDetails: payload,
          paidAt: now,
        },
      });

      if (!currentPayment.bookingId) return 'IGNORED' as const;

      // Confirm the booking unless the timeout cron already closed it.
      const confirmed = await tx.booking.updateMany({
        where: {
          id: currentPayment.bookingId,
          status: { notIn: CLOSED_BOOKING_STATUSES },
        },
        data: { status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null },
      });

      const booking = await tx.booking.findUnique({
        where: { id: currentPayment.bookingId },
        select: {
          bookingRef: true,
          guestId: true,
          hostId: true,
          status: true,
          paymentStatus: true,
          property: { select: { title: true } },
        },
      });

      if (confirmed.count === 1 && booking) {
        const listingName = booking.property?.title || booking.bookingRef;
        await tx.notification.createMany({
          data: [
            {
              userId: booking.guestId,
              type: 'BOOKING_CONFIRMED',
              title: `Booking Confirmed — ${booking.bookingRef}`,
              description: `Your booking at ${listingName} is confirmed. Your receipt is on its way.`,
              actionUrl: `/trips/${booking.bookingRef}`,
              actionLabel: 'View Trip Receipt',
              metadata: { bookingRef: booking.bookingRef },
            },
            {
              userId: booking.hostId,
              type: 'BOOKING_CONFIRMED',
              title: `Booking Confirmed — ${listingName}`,
              description: `Booking ${booking.bookingRef} is confirmed and paid. Your payout follows after checkout.`,
              actionUrl: '/host/bookings',
              actionLabel: 'View Bookings',
              metadata: { bookingRef: booking.bookingRef },
            },
          ],
        });
        await tx.outboxEvent.create({
          data: {
            eventType: BOOKING_PAID_EVENT,
            aggregateId: currentPayment.bookingId,
            payload: { bookingId: currentPayment.bookingId },
          },
        });
        return 'CONFIRMED' as const;
      }

      if (booking?.status === 'CONFIRMED' && booking.paymentStatus === 'PAID') {
        return 'IGNORED' as const;
      }

      // The timeout cron already failed the booking. Mark the payment late and
      // keep the old booking for audit.
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          bookingId: null,
          originalBookingId: currentPayment.bookingId,
          reconciliationStatus: 'LATE_UNMATCHED',
        },
      });
      if (booking) {
        await tx.notification.create({
          data: {
            userId: booking.guestId,
            type: 'SYSTEM',
            title: `Payment received after hold expired — ${booking.bookingRef}`,
            description:
              'Your payment arrived after the inventory hold expired. The booking stays cancelled. Support will contact you for reconciliation.',
            actionUrl: `/trips/${booking.bookingRef}`,
            actionLabel: 'View Booking',
            metadata: { bookingRef: booking.bookingRef },
          },
        });
      }
      await tx.outboxEvent.create({
        data: {
          eventType: PAYMENT_LATE_EVENT,
          aggregateId: currentPayment.bookingId,
          payload: { bookingId: currentPayment.bookingId },
        },
      });
      return 'LATE' as const;
    });

    if (outcome === 'LATE') {
      this.logger.warn(
        `Payment ${payment.id} arrived after its booking hold closed; it waits for admin review.`,
      );
    }
    this.logger.log(`Payment ${transToken}: ${outcome}`);
  }

  private async settlePackageCallback(packagePayment: any, payload: any) {
    const { status } = payload;
    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.packagePayment.findUniqueOrThrow({
        where: { id: packagePayment.id },
      });
      if (currentPayment.status === 'PAID') return;

      await tx.packagePayment.update({
        where: { id: packagePayment.id },
        data: {
          status: isSuccessful ? 'PAID' : 'FAILED',
          method:
            payload.paymentMethod ||
            payload.paymentType ||
            payload.method ||
            undefined,
          providerDetails: payload,
          paidAt: isSuccessful ? now : null,
        },
      });

      if (isSuccessful) {
        await this.packages.confirmPaid(
          packagePayment.packageBookingId,
          now,
          tx,
        );
        const booking = await tx.packageBooking.findUnique({
          where: { id: packagePayment.packageBookingId },
          select: {
            bookingRef: true,
            guestId: true,
            package: { select: { title: true } },
          },
        });
        if (booking) {
          await tx.notification.create({
            data: {
              userId: booking.guestId,
              type: 'BOOKING_CONFIRMED',
              title: `Package confirmed — ${booking.bookingRef}`,
              description: `Your payment for ${booking.package?.title || 'your package'} is confirmed. The package inclusions are reserved.`,
              actionUrl: `/trips/${booking.bookingRef}`,
              actionLabel: 'View Package',
              metadata: { bookingRef: booking.bookingRef },
            },
          });
        }
        return;
      }

      await tx.outboxEvent.create({
        data: {
          eventType: PACKAGE_PAYMENT_FAILED_EVENT,
          aggregateId: packagePayment.packageBookingId,
          payload: { packageBookingId: packagePayment.packageBookingId },
        },
      });
    });
  }

  /**
   * Rebooks a late payment on its failed booking. The booking service checks
   * inventory availability, subtracts it, then patches the booking, payment,
   * notifications and outbox row in one transaction.
   */
  rebookLatePayment(paymentId: string, adminId: string) {
    return this.assertLatePayment(paymentId).then((payment) =>
      this.bookings.rebookExistingBooking(
        payment.originalBookingId!,
        payment.id,
        adminId,
      ),
    );
  }

  /**
   * Refunds a late payment instead of rebooking it. The payment is marked
   * REFUNDED, the failed booking gets its refund metadata, the guest gets one
   * notice and the outbox records the refund. The inventory is already back
   * because the hold expired.
   */
  async refundLatePayment(paymentId: string, adminId: string, reason?: string) {
    const payment = await this.assertLatePayment(paymentId);
    const trimmedReason = reason?.trim() || null;

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
        select: {
          id: true,
          status: true,
          bookingId: true,
          originalBookingId: true,
          reconciliationStatus: true,
          amount: true,
        },
      });

      if (
        current.status !== 'PAID' ||
        current.bookingId ||
        current.originalBookingId !== payment.originalBookingId ||
        current.reconciliationStatus !== 'LATE_UNMATCHED'
      ) {
        throw new ConflictException(
          'The payment changed while it was being refunded. Reload it.',
        );
      }

      const now = new Date();
      const claimed = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: 'PAID',
          bookingId: null,
          reconciliationStatus: 'LATE_UNMATCHED',
        },
        data: {
          status: 'REFUNDED',
          reconciliationStatus: 'REFUNDED',
          reconciledAt: now,
          reconciledBy: adminId,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'The payment changed while it was being refunded. Reload it.',
        );
      }

      const booking = await tx.booking.findUnique({
        where: { id: payment.originalBookingId! },
        select: {
          id: true,
          bookingRef: true,
          guestId: true,
          status: true,
          paymentStatus: true,
        },
      });

      if (booking) {
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            paymentStatus: 'REFUNDED',
            refundAmount: current.amount,
          },
        });
        await tx.notification.create({
          data: {
            userId: booking.guestId,
            type: 'SYSTEM',
            title: `Late payment refunded — ${booking.bookingRef}`,
            description:
              `Your payment of ZMW ${(current.amount / 100).toFixed(2)} arrived after the hold expired and has been refunded.` +
              `${trimmedReason ? ` Reason: ${trimmedReason}.` : ''}` +
              ' The amount will reflect in 5-7 business days.',
            actionUrl: `/trips/${booking.bookingRef}`,
            actionLabel: 'View Booking',
            metadata: {
              bookingRef: booking.bookingRef,
              paymentId: payment.id,
              refundAmount: current.amount,
              ...(trimmedReason ? { reason: trimmedReason } : {}),
            },
          },
        });
      }

      await tx.outboxEvent.create({
        data: {
          eventType: PAYMENT_REFUNDED_EVENT,
          aggregateId: payment.originalBookingId!,
          payload: {
            paymentId: payment.id,
            bookingId: payment.originalBookingId,
            refundAmount: current.amount,
          },
        },
      });

      return booking;
    });

    return {
      success: true,
      paymentId: payment.id,
      bookingId: payment.originalBookingId,
      bookingRef: result?.bookingRef ?? null,
      status: 'REFUNDED',
      paymentStatus: 'REFUNDED',
      refundAmount: payment.amount,
      reconciliationStatus: 'REFUNDED',
      reconciledBy: adminId,
    };
  }

  private async assertLatePayment(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        status: true,
        bookingId: true,
        originalBookingId: true,
        reconciliationStatus: true,
        amount: true,
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== 'PAID') {
      throw new BadRequestException('Only a successful payment can be reconciled');
    }
    if (
      payment.reconciliationStatus !== 'LATE_UNMATCHED' ||
      payment.bookingId ||
      !payment.originalBookingId
    ) {
      throw new ConflictException(
        'This payment is not waiting for late payment reconciliation',
      );
    }
    return payment;
  }

  /** Payments an admin must review because the hold had closed. */
  listLatePayments() {
    return this.prisma.payment.findMany({
      where: { status: 'PAID', reconciliationStatus: 'LATE_UNMATCHED' },
      orderBy: { paidAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true } },
        originalBooking: {
          select: { id: true, bookingRef: true, status: true },
        },
      },
    });
  }

  private gatewayFor(provider: GatewayName): PaymentGateway {
    if (provider === 'AIRTEL') return this.airtel;
    if (provider === 'MTN') return this.mtn;
    return this.eskrow;
  }

  /**
   * Saves the gateway reference in one transaction. A payment that is already
   * PAID is never reset. The payment row already exists from booking creation.
   */
  private async saveProviderRef(
    target: Awaited<ReturnType<DpoService['resolvePaymentTarget']>>,
    provider: GatewayName,
    providerRef: string,
  ) {
    const { booking, packageBooking } = target;

    if (booking) {
      await this.prisma.$transaction(async (tx) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: { transToken: providerRef },
        });
        const existing = await tx.payment.findUnique({
          where: { bookingId: booking.id },
        });
        if (!existing) {
          await tx.payment.create({
            data: {
              bookingId: booking.id,
              userId: booking.guestId,
              amount: booking.amount,
              status: 'UNPAID',
              provider,
              providerRef,
            },
          });
          return;
        }
        if (existing.status === 'PAID') return;
        await tx.payment.update({
          where: { id: existing.id },
          data: {
            provider,
            providerRef,
            amount: booking.amount,
            status: 'UNPAID',
            method: null,
            providerDetails: Prisma.JsonNull,
            paidAt: null,
          },
        });
      });
      return;
    }

    const pb = packageBooking!;
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.packagePayment.findUnique({
        where: { packageBookingId: pb.id },
      });
      if (!existing) {
        await tx.packagePayment.create({
          data: {
            packageBookingId: pb.id,
            userId: pb.guestId,
            amount: pb.amount,
            status: 'UNPAID',
            provider,
            providerRef,
          },
        });
        return;
      }
      if (existing.status === 'PAID') return;
      await tx.packagePayment.update({
        where: { id: existing.id },
        data: {
          provider,
          providerRef,
          amount: pb.amount,
          status: 'UNPAID',
          method: null,
          providerDetails: Prisma.JsonNull,
          paidAt: null,
        },
      });
    });
  }
}
