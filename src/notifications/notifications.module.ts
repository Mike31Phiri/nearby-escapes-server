import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import { EMAIL_EVENTS_QUEUE, INVOICE_EVENTS_QUEUE, NOTIFICATION_EVENTS_QUEUE } from '../queues/queues.constants';
import { EmailEventsProcessor, NotificationEventsProcessor } from './notification-events.processor';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: INVOICE_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: EMAIL_EVENTS_QUEUE }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationEventsProcessor, EmailEventsProcessor],
  exports: [NotificationsService],
})
export class NotificationsModule {}
