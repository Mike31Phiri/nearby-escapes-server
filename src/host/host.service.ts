import { Injectable } from '@nestjs/common';
import { BookingsService } from '../bookings/bookings.service';

@Injectable()
export class HostBookingsService {
  constructor(private readonly bookings: BookingsService) {}
  list(userId: string) { return this.bookings.findMyBookings(userId, 'host'); }
  findOne(id: string, userId: string) { return this.bookings.findOne(id, userId, 'HOST'); }
  receipt(id: string, userId: string) { return this.bookings.getReceipt(id, userId, 'HOST'); }
  cancel(id: string, userId: string, reason?: string) { return this.bookings.cancel(id, userId, reason); }
  checkIn(id: string, userId: string) { return this.bookings.checkIn(id, userId); }
  checkOut(id: string, userId: string) { return this.bookings.checkOut(id, userId); }
  updateStatus(id: string, userId: string, status: 'CONFIRMED' | 'COMPLETED') {
    return this.bookings.updateStatus(id, userId, status);
  }
}
