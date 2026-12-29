import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { QueuesModule } from '../queues/queues.module';
import { BookingsModule } from '../bookings/bookings.module';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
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
    BullModule.registerQueue({ name: PACKAGE_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
  ],
  controllers: [GuestPackagesController, AdminPackagesController],
  providers: [PackagesService, PackageEventsProcessor],
  exports: [PackagesService],
})
export class PackagesModule {}
