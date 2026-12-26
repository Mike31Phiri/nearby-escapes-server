import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  PACKAGE_EVENTS_QUEUE,
  PACKAGE_HOLD_EXPIRED_JOB,
} from '../queues/queues.constants';
import { PackagesService } from './packages.service';

@Processor(PACKAGE_EVENTS_QUEUE)
export class PackageHoldProcessor extends WorkerHost {
  constructor(private readonly packages: PackagesService) {
    super();
  }

  async process(job: Job<{ packageBookingId: string }>) {
    if (job.name !== PACKAGE_HOLD_EXPIRED_JOB) return;
    await this.packages.expireHold(job.data.packageBookingId);
  }
}
