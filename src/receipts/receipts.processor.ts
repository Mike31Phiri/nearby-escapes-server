import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiptsService } from './receipts.service';
import {
  EMAIL_EVENTS_QUEUE,
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
  SEND_RECEIPT_EMAIL_JOB,
} from '../queues/queues.constants';

@Processor(RECEIPT_EVENTS_QUEUE)
export class ReceiptEventsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReceiptEventsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly receipts: ReceiptsService,
    @InjectQueue(EMAIL_EVENTS_QUEUE) private readonly emailQueue: Queue,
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

  /**
   * Builds the booking receipt, then adds one email job. The email job has one
   * recipient: the guest. The host never gets the receipt email.
   */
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
    const receipt = await this.receipts.generateReceipt(payload);

    if (!payload.guestEmail) {
      this.logger.warn(
        `Receipt ${receipt.receiptNo} generated but no guest email is available to send it.`,
      );
      return;
    }

    await this.emailQueue.add(
      SEND_RECEIPT_EMAIL_JOB,
      {
        bookingId,
        to: payload.guestEmail,
        subject: `Your receipt for ${payload.propertyName} (${payload.bookingRef})`,
        html: receipt.html,
        filename: receipt.filename,
        pdfBase64: receipt.pdf.toString('base64'),
      },
      { jobId: `send-receipt-email-${bookingId}` },
    );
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
  }
}
