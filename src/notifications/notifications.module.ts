import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import { NOTIFICATION_EVENTS_QUEUE, RECEIPT_EVENTS_QUEUE } from '../queues/queues.constants';
import { NotificationEventsProcessor } from './notification-events.processor';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationEventsProcessor],
  exports: [NotificationsService],
})
export class NotificationsModule {}
