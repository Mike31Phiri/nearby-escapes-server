import { Injectable } from '@nestjs/common';
import { BookingsService } from '../bookings.service';

@Injectable()
export class BookingExpirationService {
  constructor(private readonly bookings: BookingsService) {}

  expireHold(bookingId: string): Promise<boolean> {
    return this.bookings.expireHold(bookingId);
  }
}
