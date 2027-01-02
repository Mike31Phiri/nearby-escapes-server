import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ReceiptsService } from './receipts.service';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

/**
 * Receipt worker. The outbox publisher adds the job after a payment commits.
 * The service writes the Receipt row first, then builds the PDF, uploads it
 * to S3 and sets the row AVAILABLE or FAILED.
 */
@Processor(RECEIPT_EVENTS_QUEUE)
export class ReceiptEventsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReceiptEventsProcessor.name);

  constructor(private readonly receipts: ReceiptsService) {
    super();
  }

  async process(
    job: Job<{ bookingId?: string; packageBookingId?: string }>,
  ): Promise<void> {
    if (job.name === PACKAGE_RECEIPT_GENERATION_JOB) {
      if (!job.data.packageBookingId) return;
      const status = await this.receipts.generateAndStorePackage(
        job.data.packageBookingId,
      );
      this.logger.debug(
        `Package receipt ${job.data.packageBookingId}: ${status}.`,
      );
      return;
    }
    if (job.name !== RECEIPT_GENERATION_JOB) return;
    if (!job.data.bookingId) return;
    const status = await this.receipts.generateAndStoreBooking(
      job.data.bookingId,
    );
    this.logger.debug(`Receipt ${job.data.bookingId}: ${status}.`);
  }
}
