import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { EinvoiceService } from './einvoice.service';
import {
  EINVOICE_CREATE_JOB,
  EINVOICE_EVENTS_QUEUE,
  PACKAGE_EINVOICE_CREATE_JOB,
} from '../queues/queues.constants';

@Processor(EINVOICE_EVENTS_QUEUE)
export class EinvoiceProcessor extends WorkerHost {
  private readonly logger = new Logger(EinvoiceProcessor.name);

  constructor(private readonly einvoice: EinvoiceService) {
    super();
  }

  async process(
    job: Job<{ bookingId?: string; packageBookingId?: string }>,
  ): Promise<void> {
    if (job.name === EINVOICE_CREATE_JOB) {
      await this.einvoice.createBookingInvoice(job.data.bookingId!);
      return;
    }
    if (job.name === PACKAGE_EINVOICE_CREATE_JOB) {
      await this.einvoice.createPackageInvoice(job.data.packageBookingId!);
      return;
    }
    this.logger.debug(`Skip unknown e-invoice job ${job.name}.`);
  }
}
