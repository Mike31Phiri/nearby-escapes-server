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
import { Prisma } from '@prisma/client';
import axios from 'axios';
import type { User } from '@prisma/client';
import { BookingExpirationService } from '../bookings/services/booking-expiration.service';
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
    private bookings: BookingExpirationService,
    private packages: PackagesService,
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

  /**
   * Starts one DPO payment. A successful token response saves the transaction
   * token on the booking and the payment row in one transaction. A PAID
   * payment is never reset.
   */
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
        await this.prisma.$transaction(async (tx) => {
          if (booking) {
            await tx.booking.update({
              where: { bookingRef: dto.bookingRef },
              data: { transToken: result.transToken },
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
                  provider: 'DPO',
                  providerRef: result.transToken,
                },
              });
              return;
            }
            if (existing.status === 'PAID') return;
            await tx.payment.update({
              where: { id: existing.id },
              data: {
                provider: 'DPO',
                providerRef: result.transToken,
                amount: booking.amount,
                status: 'UNPAID',
                method: null,
                providerDetails: Prisma.JsonNull,
                paidAt: null,
              },
            });
            return;
          }

          const pb = packageBooking!;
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
                provider: 'DPO',
                providerRef: result.transToken,
              },
            });
            return;
          }
          if (existing.status === 'PAID') return;
          await tx.packagePayment.update({
            where: { id: existing.id },
            data: {
              provider: 'DPO',
              providerRef: result.transToken,
              amount: pb.amount,
              status: 'UNPAID',
              method: null,
              providerDetails: Prisma.JsonNull,
              paidAt: null,
            },
          });
        });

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

  /**
   * Asks DPO to verify one transaction. It only checks the owner and returns
   * the gateway result. The payment service settles the result.
   */
  async verifyToken(transToken: string, user: User) {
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
    if (!payment && !packagePayment) {
      throw new NotFoundException('Payment transaction not found');
    }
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
      const completed =
        result?.result === '000' || result?.transactionStatus === 'SUCCESSFUL';
      return { completed, result, bookingRef, transToken };
    } catch (err: any) {
      this.logger.error(`DPO verification failed: ${err.message}`);
      throw new BadRequestException('Payment verification failed');
    }
  }
}
