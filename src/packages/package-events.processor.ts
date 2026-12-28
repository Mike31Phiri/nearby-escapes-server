import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  PACKAGE_CONFIRM_PAID_JOB,
  PACKAGE_EVENTS_QUEUE,
  PACKAGE_HOLD_EXPIRED_JOB,
} from '../queues/queues.constants';
import { PackagesService } from './packages.service';

@Processor(PACKAGE_EVENTS_QUEUE)
export class PackageEventsProcessor extends WorkerHost {
  constructor(private readonly packages: PackagesService) {
    super();
  }

  async process(job: Job<{ packageBookingId: string; paidAt?: string }>) {
    if (job.name === PACKAGE_HOLD_EXPIRED_JOB) {
      await this.packages.expireHold(job.data.packageBookingId);
      return;
    }
    if (job.name !== PACKAGE_CONFIRM_PAID_JOB) return;
    await this.packages.confirmPaid(
      job.data.packageBookingId,
      job.data.paidAt ? new Date(job.data.paidAt) : new Date(),
    );
  }
}
