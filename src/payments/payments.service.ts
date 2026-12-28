import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DpoService } from './dpo.service';
import { AirtelMoneyService } from './airtel-money.service';
import { MtnMoneyService } from './mtn-money.service';
import { EskrowService } from './eskrow.service';
import { InitiatePaymentDto } from './dto/initiate-payment.dto';
import { CreateBookingDto } from '../bookings/dto/create-booking.dto';
import { BookingPaymentService } from '../bookings/services/booking-payment.service';
import { PayBookingDto } from './dto/pay-booking.dto';
import { BOOKING_PAID_EVENT, OutboxService } from '../outbox/outbox.service';
import {
  GatewayChargeResult,
  GatewayName,
  PaymentGateway,
} from './payment-gateway.types';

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
    private bookings: BookingPaymentService,
    private outbox: OutboxService,
  ) {}

  /**
   * POST /payments. The booking already exists. The guest sends the payment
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
   * Reads a provider callback or webhook. The provider body is turned into
   * one payment callback job. Duplicate callbacks use the same job id, so the
   * guest is confirmed once.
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

    await this.dpo.handleCallback({
      ...payload,
      provider,
      transToken: parsed.providerRef,
      status: parsed.successful ? 'SUCCESSFUL' : 'FAILED',
      paymentMethod: parsed.method,
    });

    return { received: true, provider };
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

  /**
   * Admin rebooking for one late payment.
   *
   * 1. Claim the payment with one conditional update. Only one admin can win.
   * 2. Create a new booking. The normal booking path checks and takes
   *    inventory atomically.
   * 3. Attach the payment to the new booking in one transaction.
   * 4. Ask the booking worker to confirm it and send the receipt.
   *
   * A lost inventory race or a lost attach race releases the claim and leaves
   * the payment as LATE_UNMATCHED for a retry or a refund.
   */
  async rebookLatePayment(
    adminId: string,
    paymentId: string,
    dto: CreateBookingDto,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        originalBooking: { select: { bookingRef: true, status: true } },
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== 'PAID') {
      throw new BadRequestException('Only a successful payment can be rebooked.');
    }
    if (payment.reconciliationStatus === 'RECONCILED') {
      throw new ConflictException(
        'This payment is already attached to a booking.',
      );
    }
    if (
      payment.reconciliationStatus !== 'LATE_UNMATCHED' ||
      payment.bookingId
    ) {
      throw new ConflictException(
        'This payment is not a late, unattached payment.',
      );
    }

    const claim = await this.prisma.payment.updateMany({
      where: {
        id: payment.id,
        bookingId: null,
        status: 'PAID',
        reconciliationStatus: 'LATE_UNMATCHED',
      },
      data: { reconciliationStatus: 'RECONCILING' },
    });
    if (claim.count !== 1) {
      throw new ConflictException(
        'Another admin is rebooking this payment. Reload the payment.',
      );
    }

    let created: any;
    try {
      created = await this.bookings.create(
        adminId,
        {
          ...dto,
          idempotencyKey:
            dto.idempotencyKey?.trim() || `rebook-${payment.id}`,
        },
        { guestId: payment.userId },
      );
    } catch (err: unknown) {
      await this.releaseClaim(payment.id);
      if (err instanceof ConflictException) {
        throw new ConflictException(
          'Inventory is no longer available for these dates. Choose other dates or refund the payment.',
        );
      }
      throw err;
    }

    try {
      // One transaction: attach the payment, confirm the new booking and write
      // the outbox event. The outbox publisher adds the notification and the
      // receipt job after the commit.
      await this.prisma.$transaction(async (tx) => {
        const link = await tx.payment.updateMany({
          where: {
            id: payment.id,
            bookingId: null,
            reconciliationStatus: 'RECONCILING',
          },
          data: {
            bookingId: created.id,
            reconciliationStatus: 'RECONCILED',
            reconciledAt: new Date(),
            reconciledBy: adminId,
          },
        });
        if (link.count !== 1) {
          throw new ConflictException(
            'The payment changed while the booking was created. Reload it.',
          );
        }
        const confirmed = await tx.booking.updateMany({
          where: { id: created.id, status: 'PENDING', paymentStatus: 'UNPAID' },
          data: { status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null },
        });
        if (confirmed.count !== 1) {
          throw new ConflictException(
            'The new booking could not be confirmed. Reload the payment.',
          );
        }
        await this.outbox.record(tx, BOOKING_PAID_EVENT, created.id, {
          bookingId: created.id,
        });
      });
    } catch (err: unknown) {
      // The new booking must not keep inventory when the link fails.
      await this.bookings
        .cancel(created.id, adminId, 'Rebooking could not attach the payment')
        .catch((cancelError: Error) =>
          this.logger.error(
            `Could not cancel booking ${created.bookingRef}: ${cancelError.message}`,
          ),
        );
      await this.releaseClaim(payment.id);
      throw err;
    }

    return {
      success: true,
      paymentId: payment.id,
      originalBookingRef: payment.originalBooking?.bookingRef ?? null,
      bookingRef: created.bookingRef,
      booking: created,
    };
  }

  private async releaseClaim(paymentId: string): Promise<void> {
    await this.prisma.payment.updateMany({
      where: {
        id: paymentId,
        bookingId: null,
        reconciliationStatus: 'RECONCILING',
      },
      data: { reconciliationStatus: 'LATE_UNMATCHED' },
    });
  }

  private gatewayFor(provider: GatewayName): PaymentGateway {
    if (provider === 'AIRTEL') return this.airtel;
    if (provider === 'MTN') return this.mtn;
    return this.eskrow;
  }

  private async saveProviderRef(
    target: Awaited<ReturnType<DpoService['resolvePaymentTarget']>>,
    provider: GatewayName,
    providerRef: string,
  ) {
    const { booking, packageBooking } = target;

    if (booking) {
      await this.prisma.booking.update({
        where: { id: booking.id },
        data: { transToken: providerRef },
      });
      await this.prisma.payment.upsert({
        where: { bookingId: booking.id },
        update: {
          provider,
          providerRef,
          amount: booking.amount,
          status: 'UNPAID',
          method: null,
          providerDetails: Prisma.JsonNull,
          paidAt: null,
        },
        create: {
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

    const pb = packageBooking!;
    await this.prisma.packagePayment.upsert({
      where: { packageBookingId: pb.id },
      update: {
        provider,
        providerRef,
        amount: pb.amount,
        status: 'UNPAID',
        method: null,
        providerDetails: Prisma.JsonNull,
        paidAt: null,
      },
      create: {
        packageBookingId: pb.id,
        userId: pb.guestId,
        amount: pb.amount,
        status: 'UNPAID',
        provider,
        providerRef,
      },
    });
  }
}
