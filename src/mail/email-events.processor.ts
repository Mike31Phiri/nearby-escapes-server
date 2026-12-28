import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  EMAIL_EVENTS_QUEUE,
  SEND_RECEIPT_EMAIL_JOB,
} from '../queues/queues.constants';
import { MailService } from './mail.service';

type SendReceiptEmailJob = {
  bookingId: string;
  to: string;
  subject: string;
  html: string;
  filename: string;
  pdfBase64: string;
};

/**
 * Sends the receipt email. The receipt worker adds the job after it builds
 * the PDF. The only recipient is the guest address in the job data.
 */
@Processor(EMAIL_EVENTS_QUEUE)
export class EmailEventsProcessor extends WorkerHost {
  constructor(private readonly mail: MailService) {
    super();
  }

  async process(job: Job<SendReceiptEmailJob>): Promise<void> {
    if (job.name !== SEND_RECEIPT_EMAIL_JOB) return;
    await this.mail.sendReceiptEmail(
      job.data.to,
      job.data.subject,
      job.data.html,
      {
        filename: job.data.filename,
        content: Buffer.from(job.data.pdfBase64, 'base64'),
      },
    );
  }
}
