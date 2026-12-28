import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTokenDto } from './dto/create-token.dto';
import { PaymentStatus, Prisma } from '@prisma/client';
import axios from 'axios';
import type { User } from '@prisma/client';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_CONFIRM_PAID_JOB,
  PACKAGE_EVENTS_QUEUE,
  PACKAGE_PAYMENT_FAILED_JOB,
  PAYMENT_CALLBACK_JOB,
  PAYMENT_EVENTS_QUEUE,
  PAYMENT_FAILED_JOB,
  PAYMENT_LATE_JOB,
} from '../queues/queues.constants';
import { BookingExpirationService } from '../bookings/services/booking-expiration.service';
import { PackagesService } from '../packages/packages.service';
import { BOOKING_PAID_EVENT } from '../outbox/outbox.service';

@Injectable()
export class DpoService {
  private readonly logger = new Logger(DpoService.name);
  private readonly dpoApiUrl: string;
  private readonly companyToken: string;
  private readonly serviceTypeId: string;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private bookings: BookingExpirationService,
    private packages: PackagesService,
    @InjectQueue(PAYMENT_EVENTS_QUEUE) private paymentQueue: Queue,
    @InjectQueue(PACKAGE_EVENTS_QUEUE) private packageQueue: Queue,
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private notificationQueue: Queue,
  ) {
    this.dpoApiUrl = 'https://secure.directpay.online/directtrade/TPG';
    this.companyToken = config.get<string>('DPO_COMPANY_TOKEN') || '';
    this.serviceTypeId = config.get<string>('DPO_SERVICE_TYPE_ID') || '6666';
  }

  /**
   * Checks the booking or package booking for a payment attempt. All gateways
   * use this same check before they start a payment.
   */
  async resolvePaymentTarget(user: User, bookingRef: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { bookingRef },
    });
    const packageBooking = booking
      ? null
      : await this.prisma.packageBooking.findUnique({
          where: { bookingRef },
          include: { payment: true },
        });
    if (!booking && !packageBooking) throw new NotFoundException('Booking not found');
    const ownerGuestId = booking?.guestId ?? packageBooking!.guestId;
    const paymentStatus = booking?.paymentStatus ?? packageBooking!.paymentStatus;
    const bookingStatus = booking?.status ?? packageBooking!.status;
    const expiresAt = booking ? booking.expiresAt : packageBooking!.expiresAt;
    const amount = booking?.amount ?? packageBooking!.amount;
    const currency = booking?.currency ?? packageBooking!.currency;
    if (
      ownerGuestId !== user.id &&
      user.role !== 'ADMIN' &&
      user.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the booking guest or an admin can initiate its payment',
      );
    }
    if (
      bookingStatus === 'CANCELLED' ||
      bookingStatus === 'EXPIRED' ||
      bookingStatus === 'FAILED'
    ) {
      throw new BadRequestException(
        'This booking has been cancelled, failed, or has expired.',
      );
    }
    if (paymentStatus === 'PAID') {
      throw new BadRequestException('This booking has already been paid.');
    }
    if (
      bookingStatus === 'PENDING' &&
      expiresAt &&
      expiresAt < new Date()
    ) {
      if (booking) await this.bookings.expireHold(booking.id);
      else await this.packages.expireHold(packageBooking!.id);
      throw new BadRequestException(
        'Your 10-minute booking hold has expired. Please initiate a new booking.',
      );
    }

    return { booking, packageBooking, amount, currency };
  }

  async createPaymentToken(user: User, dto: CreateTokenDto) {
    const { booking, packageBooking, amount, currency } =
      await this.resolvePaymentTarget(user, dto.bookingRef);

    const callbackUrl =
      dto.callbackUrl ||
      `${this.config.get('NEXT_PUBLIC_APP_URL') || 'http://localhost:3000'}/checkout/confirmation`;

    const [firstName, ...lastNameParts] = dto.customer.name.split(' ');
    const lastName = lastNameParts.join(' ') || firstName;

    const payload = {
      companyToken: this.companyToken,
      accountType: 'GENERAL',
      transaction: {
        paymentAmount: (amount / 100).toFixed(2),
        paymentCurrency: currency,
        companyRef: dto.bookingRef,
        customerFirstName: firstName,
        customerLastName: lastName,
        customerPhone: dto.customer.phone,
        customerEmail: dto.customer.email || user.email,
        serviceTypeId: this.serviceTypeId,
        redirectURL: callbackUrl,
        backURL: callbackUrl,
      },
    };

    try {
      const response = await axios.post(
        `${this.dpoApiUrl}/createToken`,
        payload,
      );
      const result = response.data;

      if (result?.transToken) {
        // Update booking with transToken
        if (booking) {
          await this.prisma.booking.update({
            where: { bookingRef: dto.bookingRef },
            data: { transToken: result.transToken },
          });
          await this.prisma.payment.upsert({
            where: { bookingId: booking.id },
            update: {
              providerRef: result.transToken,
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
              status: 'UNPAID' as PaymentStatus,
              provider: 'DPO',
              providerRef: result.transToken,
            },
          });
        } else {
          await this.prisma.packagePayment.update({
            where: { packageBookingId: packageBooking!.id },
            data: {
              providerRef: result.transToken,
              amount: packageBooking!.amount,
              status: 'UNPAID',
              method: null,
              providerDetails: Prisma.JsonNull,
              paidAt: null,
            },
          });
        }

        return {
          success: true,
          transToken: result.transToken,
          paymentUrl: `https://secure.directpay.online/pay/${result.transToken}`,
          bookingRef: dto.bookingRef,
          message: 'Payment token created successfully.',
        };
      }

      throw new Error(result?.result || 'Failed to create DPO payment token');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown DPO error';
      this.logger.error(`DPO token creation failed: ${message}`);
      throw new BadRequestException(
        `Payment initialization failed: ${message}`,
      );
    }
  }

  async verifyPayment(transToken: string, user: User) {
    const payment = await this.prisma.payment.findFirst({
      where: { providerRef: transToken },
      include: { booking: true },
    });
    const packagePayment = payment
      ? null
      : await this.prisma.packagePayment.findFirst({
          where: { providerRef: transToken },
          include: { packageBooking: true },
        });
    if (!payment && !packagePayment) throw new NotFoundException('Payment transaction not found');
    const guestId =
      payment?.booking?.guestId ?? packagePayment!.packageBooking.guestId;
    const bookingRef =
      payment?.booking?.bookingRef ?? packagePayment!.packageBooking.bookingRef;
    if (
      guestId !== user.id &&
      user.role !== 'ADMIN' &&
      user.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the booking guest or an admin can verify this transaction',
      );
    }

    try {
      const response = await axios.post(`${this.dpoApiUrl}/verifyToken`, {
        companyToken: this.companyToken,
        transToken,
      });

      const result = response.data;

      let status = 'pending';
      if (
        result?.result === '000' ||
        result?.transactionStatus === 'SUCCESSFUL'
      ) {
        status = 'completed';
        await this.handleCallback({
          ...result,
          transToken,
          status: 'SUCCESSFUL',
          paymentMethod: result?.paymentMethod || result?.paymentType,
        });
      } else if (result?.result !== '000') {
        status = 'failed';
        await this.handleCallback({ ...result, transToken, status: 'FAILED' });
      }

      return {
        success: status === 'completed',
        transToken,
        status,
        bookingRef,
        ...result,
      };
    } catch (err: any) {
      this.logger.error(`DPO verification failed: ${err.message}`);
      throw new BadRequestException('Payment verification failed');
    }
  }

  async handleCallback(payload: any): Promise<void> {
    const { transToken, status } = payload || {};
    if (!transToken) throw new BadRequestException('Invalid webhook payload');

    await this.paymentQueue.add(
      PAYMENT_CALLBACK_JOB,
      { ...payload, transToken, status },
      {
        jobId: `payment-callback-${transToken}-${status || 'unknown'}`,
        attempts: 8,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );
  }

  async processCallback(payload: any): Promise<void> {
    const { transToken, status } = payload;

    if (!transToken) throw new BadRequestException('Invalid webhook payload');

    const payment = await this.prisma.payment.findFirst({
      where: { providerRef: transToken },
    });

    if (!payment) {
      const packagePayment = await this.prisma.packagePayment.findFirst({
        where: { providerRef: transToken },
      });
      if (packagePayment) {
        await this.processPackageCallback(packagePayment, payload);
        return;
      }
      this.logger.error(`Payment not found for token: ${transToken}`);
      return;
    }

    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const now = new Date();
    const method =
      payload.paymentMethod || payload.paymentType || payload.method || undefined;

    // One transaction for the payment row, the booking row and the outbox row.
    // Either all three are written or none of them.
    const outcome = await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });

      if (!isSuccessful) {
        if (currentPayment.status === 'PAID') return 'IGNORED' as const;
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'FAILED',
            method,
            providerDetails: payload,
            paidAt: null,
          },
        });
        return 'FAILED' as const;
      }

      if (currentPayment.status === 'PAID') {
        return 'IGNORED' as const;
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

      // Claim the open hold and mark it paid in the same step.
      const confirmed = await tx.booking.updateMany({
        where: {
          id: currentPayment.bookingId,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
        data: { status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null },
      });

      if (confirmed.count === 1) {
        await tx.outboxEvent.create({
          data: {
            eventType: BOOKING_PAID_EVENT,
            aggregateId: currentPayment.bookingId,
            payload: { bookingId: currentPayment.bookingId },
          },
        });
        return 'CONFIRMED' as const;
      }

      const booking = await tx.booking.findUnique({
        where: { id: currentPayment.bookingId },
        select: { status: true, paymentStatus: true },
      });
      if (booking?.status === 'CONFIRMED' && booking.paymentStatus === 'PAID') {
        return 'IGNORED' as const;
      }

      // The money arrived after the hold closed. The booking stays as it is.
      // Detach the payment and keep the old booking for audit.
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          bookingId: null,
          originalBookingId: currentPayment.bookingId,
          reconciliationStatus: 'LATE_UNMATCHED',
        },
      });
      return 'LATE' as const;
    });

    if (outcome === 'LATE') {
      await this.notificationQueue.add(
        PAYMENT_LATE_JOB,
        { bookingId: payment.bookingId },
        { jobId: `late-payment-${payment.bookingId}` },
      );
      this.logger.warn(
        `Payment ${payment.id} arrived after its booking hold closed; it waits for admin review.`,
      );
    } else if (outcome === 'FAILED' && payment.bookingId) {
      await this.notificationQueue.add(
        PAYMENT_FAILED_JOB,
        { bookingId: payment.bookingId },
        { jobId: `failed-notification-${payment.bookingId}` },
      );
    }

    this.logger.log(`Payment ${transToken}: ${outcome}`);
  }

  private async processPackageCallback(packagePayment: any, payload: any) {
    const { transToken, status } = payload;
    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const now = new Date();
    const recorded = await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.packagePayment.findUniqueOrThrow({
        where: { id: packagePayment.id },
      });
      if (currentPayment.status === 'PAID') return false;
      await tx.packagePayment.update({
        where: { id: packagePayment.id },
        data: {
          status: isSuccessful ? 'PAID' : 'UNPAID',
          method:
            payload.paymentMethod || payload.paymentType || payload.method || undefined,
          providerDetails: payload,
          paidAt: isSuccessful ? now : null,
        },
      });
      return true;
    });

    if (isSuccessful) {
      await this.packageQueue.add(
        PACKAGE_CONFIRM_PAID_JOB,
        {
          packageBookingId: packagePayment.packageBookingId,
          paidAt: now.toISOString(),
          transToken,
        },
        { jobId: `package-confirm-paid-${packagePayment.packageBookingId}` },
      );
    } else if (recorded) {
      await this.notificationQueue.add(
        PACKAGE_PAYMENT_FAILED_JOB,
        { packageBookingId: packagePayment.packageBookingId },
        {
          jobId: `package-failed-notification-${packagePayment.packageBookingId}`,
        },
      );
    }
  }

}
