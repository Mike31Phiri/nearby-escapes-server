import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import { BookingsModule } from '../bookings/bookings.module';
import { OutboxModule } from '../outbox/outbox.module';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { AdminPackagesController } from './controllers/admin.controller';
import { GuestPackagesController } from './controllers/guest.controller';
import { PackageEventsProcessor } from './package-events.processor';
import { PackagesService } from './packages.service';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    BookingsModule,
    OutboxModule,
    QueueRegistrationModule.forQueues([
      PACKAGE_EVENTS_QUEUE,
      NOTIFICATION_EVENTS_QUEUE,
    ]),
  ],
  controllers: [GuestPackagesController, AdminPackagesController],
  providers: [PackagesService, PackageEventsProcessor],
  exports: [PackagesService],
})
export class PackagesModule {}
