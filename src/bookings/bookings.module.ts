import { Module } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import { BOOKING_EVENTS_QUEUE } from '../queues/queues.constants';
import { BookingHoldProcessor } from './booking-hold.processor';

@Module({
  imports: [
    NotificationsModule,
    QueuesModule,
    BullModule.registerQueue({ name: BOOKING_EVENTS_QUEUE }),
  ],
  providers: [BookingsService, BookingHoldProcessor],
  controllers: [BookingsController],
  exports: [BookingsService],
})
export class BookingsModule {}
