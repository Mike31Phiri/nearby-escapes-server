import { Injectable } from '@nestjs/common';
import { CreateBookingDto } from '../dto/create-booking.dto';
import { BookingsService } from '../bookings.service';

@Injectable()
export class BookingPaymentService {
  constructor(private readonly bookings: BookingsService) {}

  create(userId: string | undefined, dto: CreateBookingDto, options?: { guestId?: string }) {
    return this.bookings.create(userId, dto, options);
  }
}
