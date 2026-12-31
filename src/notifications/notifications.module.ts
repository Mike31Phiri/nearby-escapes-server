import { Module } from '@nestjs/common';
import { AdminNotificationsController } from './controllers/admin.controller';
import { GuestNotificationsController } from './controllers/guest.controller';
import { HostNotificationsController } from './controllers/host.controller';
import { NotificationsService } from './notifications.service';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import { NOTIFICATION_EVENTS_QUEUE } from '../queues/queues.constants';
import { NotificationEventsProcessor } from './notification-events.processor';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([NOTIFICATION_EVENTS_QUEUE]),
  ],
  controllers: [
    GuestNotificationsController,
    HostNotificationsController,
    AdminNotificationsController,
  ],
  // TESTING: processor provider commented out so notification jobs are not
  // consumed. Queue registration remains available for re-enabling.
  providers: [NotificationsService /*, NotificationEventsProcessor */],
  exports: [NotificationsService],
})
export class NotificationsModule {}
