import { Module } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import {
  BOOKING_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { BookingHoldProcessor } from './booking-hold.processor';
import { BookingAvailabilityModule } from './booking-availability.module';
import { BookingReadService } from './booking-read.service';

@Module({
  imports: [
    BookingAvailabilityModule,
    QueuesModule,
    BullModule.registerQueue({ name: BOOKING_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: RECEIPT_EVENTS_QUEUE }),
  ],
  providers: [BookingsService, BookingReadService, BookingHoldProcessor],
  controllers: [BookingsController],
  exports: [BookingsService],
})
export class BookingsModule {}
