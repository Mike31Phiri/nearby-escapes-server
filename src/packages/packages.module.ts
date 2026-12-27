import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { QueuesModule } from '../queues/queues.module';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { PackagesController } from './packages.controller';
import { PackageEventsProcessor } from './package-events.processor';
import { PackagesService } from './packages.service';
import { BookingAvailabilityModule } from '../bookings/booking-availability.module';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    BookingAvailabilityModule,
    BullModule.registerQueue({ name: PACKAGE_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
  ],
  controllers: [PackagesController],
  providers: [PackagesService, PackageEventsProcessor],
  exports: [PackagesService],
})
export class PackagesModule {}
