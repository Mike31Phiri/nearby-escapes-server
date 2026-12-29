import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { BookingRoleGuard } from '../booking-role.guard';
import { BookingsService } from '../bookings.service';
import { CancelBookingDto } from '../dto/cancel-booking.dto';
import { RebookBookingDto } from '../dto/rebook-booking.dto';
import { UpdateBookingDto } from '../dto/update-booking.dto';

@ApiTags('Admin bookings')
@ApiBearerAuth('access-token')
@Controller('bookings/admin')
@UseGuards(JwtAuthGuard, BookingRoleGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list() {
    return this.bookings.findAllBookings();
  }

  @Get('deleted')
  listDeleted() {
    return this.bookings.findDeletedBookings();
  }

  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  receipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.getReceipt(id, user.id, 'ADMIN');
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.findOne(id, user.id, 'ADMIN');
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CancelBookingDto) {
    return this.bookings.cancel(id, user.id, dto?.reason);
  }

  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  checkIn(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.checkIn(id, user.id);
  }

  @Post(':id/check-out')
  @HttpCode(HttpStatus.OK)
  checkOut(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.checkOut(id, user.id);
  }

  @Post(':id/rebook')
  @HttpCode(HttpStatus.CREATED)
  rebook(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: RebookBookingDto) {
    return this.bookings.rebookExistingBooking(id, dto.paymentId, user.id);
  }

  @Patch(':id')
  patch(@Param('id') id: string, @Body() dto: UpdateBookingDto) {
    return this.bookings.patchBookingByAdmin(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    return this.bookings.softDeleteBooking(id);
  }
}
