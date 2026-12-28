import { Module } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';
import { BookingAvailabilityModule } from './booking-availability.module';
import { BookingReadService } from './booking-read.service';

@Module({
  imports: [BookingAvailabilityModule],
  providers: [BookingsService, BookingReadService],
  controllers: [BookingsController],
  exports: [BookingsService],
})
export class BookingsModule {}
