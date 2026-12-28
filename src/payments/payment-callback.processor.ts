import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { DpoService } from './dpo.service';
import {
  PAYMENT_CALLBACK_JOB,
  PAYMENT_EVENTS_QUEUE,
} from '../queues/queues.constants';

@Processor(PAYMENT_EVENTS_QUEUE)
export class PaymentCallbackProcessor extends WorkerHost {
  constructor(private readonly dpoService: DpoService) {
    super();
  }

  async process(job: Job<{ transToken?: string }>): Promise<void> {
    if (job.name !== PAYMENT_CALLBACK_JOB) return;
    await this.dpoService.processCallback(job.data);
  }
}
