import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { QueuesModule } from '../queues/queues.module';
import { RECEIPT_EVENTS_QUEUE } from '../queues/queues.constants';
import { ReceiptEventsProcessor } from './receipts.processor';
import { ReceiptsService } from './receipts.service';

@Module({
  imports: [
    PrismaModule,
    NotificationsModule,
    QueuesModule,
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
  ],
  providers: [ReceiptsService, ReceiptEventsProcessor],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
