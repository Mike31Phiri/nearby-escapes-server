import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ReceiptsService } from './receipts.service';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

@Processor(RECEIPT_EVENTS_QUEUE)
export class ReceiptEventsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReceiptEventsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly receipts: ReceiptsService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  async process(
    job: Job<{ bookingId?: string; packageBookingId?: string }>,
  ): Promise<void> {
    if (job.name === PACKAGE_RECEIPT_GENERATION_JOB) {
      await this.processPackageReceipt(job.data.packageBookingId!);
      return;
    }
    if (job.name !== RECEIPT_GENERATION_JOB) return;
    await this.processBookingReceipt(job.data.bookingId!);
  }

  private async processBookingReceipt(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        guest: true,
        property: true,
        payment: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping receipt for booking ${bookingId}: not paid or not found.`,
      );
      return;
    }
    const payload = this.receipts.buildBookingPayload(booking);
    await this.receipts.sendReceipt(payload);
    await this.notifications.enqueueReceiptReadyNotification(booking.id);
  }

  private async processPackageReceipt(packageBookingId: string) {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { id: packageBookingId },
      include: { guest: true, package: true, payment: true },
    });
    if (!booking || booking.paymentStatus !== 'PAID') {
      this.logger.warn(
        `Skipping package receipt for ${packageBookingId}: not paid or not found.`,
      );
      return;
    }
    const payload = this.receipts.buildPackagePayload(booking);
    await this.receipts.sendReceipt(payload);
    await this.notifications.enqueuePackageReceiptReadyNotification(
      booking.id,
    );
  }
}
