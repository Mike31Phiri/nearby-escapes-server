import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { UploadsModule } from '../uploads/uploads.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import { RECEIPT_EVENTS_QUEUE } from '../queues/queues.constants';
import { ReceiptEventsProcessor } from './receipts.processor';
import { ReceiptsService } from './receipts.service';
import { AdminReceiptsController } from './controllers/admin.controller';

@Module({
  imports: [
    PrismaModule,
    UploadsModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([RECEIPT_EVENTS_QUEUE]),
  ],
  controllers: [AdminReceiptsController],
  providers: [ReceiptsService, ReceiptEventsProcessor],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
