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
  PACKAGE_PAYMENT_FAILED_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_PAYMENT_SUCCEEDED_JOB,
  PACKAGE_RECEIPT_GENERATION_JOB,
  PAYMENT_CALLBACK_JOB,
  PAYMENT_EVENTS_QUEUE,
  PAYMENT_FAILED_JOB,
  PAYMENT_LATE_JOB,
  PAYMENT_SUCCEEDED_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';
import { BookingsService } from '../bookings/bookings.service';
import { PackagesService } from '../packages/packages.service';

@Injectable()
export class DpoService {
  private readonly logger = new Logger(DpoService.name);
  private readonly dpoApiUrl: string;
  private readonly companyToken: string;
  private readonly serviceTypeId: string;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private bookings: BookingsService,
    private packages: PackagesService,
    @InjectQueue(PAYMENT_EVENTS_QUEUE) private paymentQueue: Queue,
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private notificationQueue: Queue,
    @InjectQueue(RECEIPT_EVENTS_QUEUE) private receiptQueue: Queue,
  ) {
    this.dpoApiUrl = 'https://secure.directpay.online/directtrade/TPG';
    this.companyToken = config.get<string>('DPO_COMPANY_TOKEN') || '';
    this.serviceTypeId = config.get<string>('DPO_SERVICE_TYPE_ID') || '6666';
  }

  async createPaymentToken(user: User, dto: CreateTokenDto) {
    const booking = await this.prisma.booking.findUnique({
      where: { bookingRef: dto.bookingRef },
    });
    const packageBooking = booking
      ? null
      : await this.prisma.packageBooking.findUnique({
          where: { bookingRef: dto.bookingRef },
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
    if (bookingStatus === 'CANCELLED' || bookingStatus === 'EXPIRED') {
      throw new BadRequestException(
        'This booking has been cancelled or has expired.',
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
    const guestId = payment?.booking.guestId ?? packagePayment!.packageBooking.guestId;
    const bookingRef = payment?.booking.bookingRef ?? packagePayment!.packageBooking.bookingRef;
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
      include: {
        booking: true,
      },
    });

    if (!payment) {
      const packagePayment = await this.prisma.packagePayment.findFirst({
        where: { providerRef: transToken },
        include: { packageBooking: true },
      });
      if (packagePayment) {
        await this.processPackageCallback(packagePayment, payload);
        return;
      }
      this.logger.error(`Payment not found for token: ${transToken}`);
      return;
    }

    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const newStatus: PaymentStatus = isSuccessful ? 'PAID' : 'UNPAID';

    const now = new Date();
    const transition = await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      const currentBooking = await tx.booking.findUnique({
          where: { id: payment.bookingId },
          select: { status: true, paymentStatus: true },
        });
      if (currentPayment.status === 'PAID') {
        return currentBooking?.status === 'CONFIRMED' && currentBooking.paymentStatus === 'PAID'
          ? ('paid' as const)
          : ('late-paid' as const);
      }
      if (!isSuccessful && currentBooking?.status !== 'PENDING') {
        return 'booking-not-pending' as const;
      }

      const bookingTransition = isSuccessful
        ? await this.bookings.confirmPaidFromGateway(
            tx,
            payment.bookingId,
            now,
          )
        : { count: 1 };

      const accepted = bookingTransition.count === 1;
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: isSuccessful ? 'PAID' : 'UNPAID',
          method:
            payload.paymentMethod || payload.paymentType || payload.method || undefined,
          providerDetails: payload,
          paidAt: isSuccessful ? now : null,
        },
      });

      if (isSuccessful && accepted) return 'paid' as const;
      if (isSuccessful) return 'late-paid' as const;
      if (!isSuccessful && accepted) return 'failed' as const;
      return 'booking-not-pending' as const;
    });

    if (transition === 'paid') {
      await this.notificationQueue.add(
        PAYMENT_SUCCEEDED_JOB,
        { bookingId: payment.bookingId },
        { jobId: `paid-notification-${payment.bookingId}` },
      );
      await this.receiptQueue.add(
        RECEIPT_GENERATION_JOB,
        { bookingId: payment.bookingId },
        { jobId: `receipt-${payment.bookingId}` },
      );
    } else if (transition === 'late-paid') {
      this.logger.error(
        `Successful payment ${transToken} arrived after booking ${payment.bookingId} was no longer pending; it needs refund/reconciliation.`,
      );
      await this.notificationQueue.add(
        PAYMENT_LATE_JOB,
        { bookingId: payment.bookingId },
        { jobId: `late-payment-${payment.bookingId}` },
      );
    } else if (transition === 'failed') {
      await this.notificationQueue.add(
        PAYMENT_FAILED_JOB,
        { bookingId: payment.bookingId },
        { jobId: `failed-notification-${payment.bookingId}` },
      );
    }

    this.logger.log(
      `Payment ${transToken} recorded as ${newStatus}; transition=${transition}`,
    );
  }

  private async processPackageCallback(packagePayment: any, payload: any) {
    const { transToken, status } = payload;
    const isSuccessful = status === 'SUCCESSFUL' || status === '000';
    const now = new Date();
    const transition = await this.prisma.$transaction(async (tx) => {
      const currentPayment = await tx.packagePayment.findUniqueOrThrow({
        where: { id: packagePayment.id },
      });
      const currentBooking = await tx.packageBooking.findUnique({
        where: { id: packagePayment.packageBookingId },
        select: { status: true, paymentStatus: true },
      });
      if (currentPayment.status === 'PAID') {
        return currentBooking?.status === 'CONFIRMED' && currentBooking.paymentStatus === 'PAID'
          ? ('paid' as const)
          : ('late-paid' as const);
      }
      if (!isSuccessful && currentBooking?.status !== 'PENDING') {
        return 'booking-not-pending' as const;
      }

      const result = isSuccessful
        ? await this.packages.confirmPaidFromGateway(
            tx,
            packagePayment.packageBookingId,
            now,
          )
        : { count: 1 };
      await tx.packagePayment.update({
        where: { id: packagePayment.id },
        data: {
          status: isSuccessful ? 'PAID' : 'UNPAID',
          method: payload.paymentMethod || payload.paymentType || payload.method || undefined,
          providerDetails: payload,
          paidAt: isSuccessful ? now : null,
        },
      });
      if (isSuccessful && result.count === 1) return 'paid' as const;
      if (isSuccessful) return 'late-paid' as const;
      if (currentBooking?.status === 'PENDING') return 'failed' as const;
      return 'booking-not-pending' as const;
    });

    if (transition === 'paid') {
      await this.notificationQueue.add(
        PACKAGE_PAYMENT_SUCCEEDED_JOB,
        { packageBookingId: packagePayment.packageBookingId },
        { jobId: `package-paid-notification-${packagePayment.packageBookingId}` },
      );
      await this.receiptQueue.add(
        PACKAGE_RECEIPT_GENERATION_JOB,
        { packageBookingId: packagePayment.packageBookingId },
        { jobId: `package-receipt-${packagePayment.packageBookingId}` },
      );
    } else if (transition === 'late-paid') {
      this.logger.error(`Successful payment ${transToken} arrived after package booking ${packagePayment.packageBooking.bookingRef} expired.`);
      await this.notificationQueue.add(
        PACKAGE_PAYMENT_LATE_JOB,
        { packageBookingId: packagePayment.packageBookingId },
        { jobId: `package-late-payment-${packagePayment.packageBookingId}` },
      );
    } else if (transition === 'failed') {
      await this.notificationQueue.add(
        PACKAGE_PAYMENT_FAILED_JOB,
        { packageBookingId: packagePayment.packageBookingId },
        { jobId: `package-failed-notification-${packagePayment.packageBookingId}` },
      );
    }
  }

}
