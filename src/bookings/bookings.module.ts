import { Module } from '@nestjs/common';
import { AdminBookingsController } from './controllers/admin.controller';
import { GuestBookingsController } from './controllers/guest.controller';
import { HostBookingsController } from './controllers/host.controller';
import { BookingsService } from './bookings.service';
import { BookingExpirationService } from './services/booking-expiration.service';
import { BookingRoleGuard } from './booking-role.guard';

@Module({
  controllers: [
    GuestBookingsController,
    HostBookingsController,
    AdminBookingsController,
  ],
  providers: [
    BookingsService,
    BookingExpirationService,
    BookingRoleGuard,
  ],
  exports: [BookingsService, BookingExpirationService, BookingRoleGuard],
})
export class BookingsModule {}
