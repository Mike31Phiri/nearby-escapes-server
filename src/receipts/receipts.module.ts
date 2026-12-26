import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import { QueuesModule } from '../queues/queues.module';
import {
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { ReceiptEventsProcessor } from './receipts.processor';
import { ReceiptsService } from './receipts.service';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    QueuesModule,
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
  ],
  providers: [ReceiptsService, ReceiptEventsProcessor],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
