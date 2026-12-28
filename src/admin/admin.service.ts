import { Injectable } from '@nestjs/common';
import { BookingsService } from '../bookings/bookings.service';
import { CreateBookingDto } from '../bookings/dto/create-booking.dto';
import { UpdateBookingDto } from '../bookings/dto/update-booking.dto';

@Injectable()
export class AdminBookingsService {
  constructor(private readonly bookings: BookingsService) {}
  list() { return this.bookings.findAllBookings(); }
  listDeleted() { return this.bookings.findDeletedBookings(); }
  findOne(id: string, adminId: string) { return this.bookings.findOne(id, adminId, 'ADMIN'); }
  receipt(id: string, adminId: string) { return this.bookings.getReceipt(id, adminId, 'ADMIN'); }
  cancel(id: string, adminId: string, reason?: string) { return this.bookings.cancel(id, adminId, reason); }
  checkIn(id: string, adminId: string) { return this.bookings.checkIn(id, adminId); }
  checkOut(id: string, adminId: string) { return this.bookings.checkOut(id, adminId); }
  patch(id: string, dto: UpdateBookingDto) { return this.bookings.patchBookingByAdmin(id, dto); }
  delete(id: string) { return this.bookings.softDeleteBooking(id); }
  rebook(id: string, adminId: string, dto: CreateBookingDto) {
    return this.bookings.rebookFailedBooking(id, adminId, dto);
  }
}
