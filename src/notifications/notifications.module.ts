import { Module } from '@nestjs/common';
import { AdminNotificationsController } from './controllers/admin.controller';
import { GuestNotificationsController } from './controllers/guest.controller';
import { HostNotificationsController } from './controllers/host.controller';
import { NotificationsService } from './notifications.service';
import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import { NOTIFICATION_EVENTS_QUEUE } from '../queues/queues.constants';
import { NotificationEventsProcessor } from './notification-events.processor';

@Module({
  imports: [
    PrismaModule,
    MailModule,
    QueuesModule,
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
  ],
  controllers: [
    GuestNotificationsController,
    HostNotificationsController,
    AdminNotificationsController,
  ],
  providers: [NotificationsService, NotificationEventsProcessor],
  exports: [NotificationsService],
})
export class NotificationsModule {}
