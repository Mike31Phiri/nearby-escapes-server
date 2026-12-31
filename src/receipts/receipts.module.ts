import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import {
  EMAIL_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { ReceiptEventsProcessor } from './receipts.processor';
import { ReceiptsService } from './receipts.service';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([
      RECEIPT_EVENTS_QUEUE,
      EMAIL_EVENTS_QUEUE,
    ]),
  ],
  providers: [ReceiptsService, ReceiptEventsProcessor],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
