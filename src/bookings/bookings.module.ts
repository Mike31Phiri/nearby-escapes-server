import { Module } from '@nestjs/common';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { BookingPaymentService } from './services/booking-payment.service';
import { BookingExpirationService } from './services/booking-expiration.service';
import { BookingRoleGuard } from './booking-role.guard';

@Module({
  controllers: [
    BookingsController,
  ],
  providers: [
    BookingsService,
    BookingPaymentService,
    BookingExpirationService,
    BookingRoleGuard,
  ],
  exports: [BookingsService, BookingPaymentService, BookingExpirationService, BookingRoleGuard],
})
export class BookingsModule {}
