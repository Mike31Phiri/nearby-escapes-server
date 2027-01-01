import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import {
  EINVOICE_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { OutboxService } from './outbox.service';
import { OutboxPublisher } from './outbox.publisher';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([
      NOTIFICATION_EVENTS_QUEUE,
      RECEIPT_EVENTS_QUEUE,
      EINVOICE_EVENTS_QUEUE,
    ]),
  ],
  providers: [OutboxService, OutboxPublisher],
  exports: [OutboxService],
})
export class OutboxModule {}
