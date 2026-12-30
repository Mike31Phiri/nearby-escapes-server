import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { BookingRoleGuard } from '../booking-role.guard';
import { BookingsService } from '../bookings.service';
import { CancelBookingDto } from '../dto/cancel-booking.dto';
import { UpdateBookingDto } from '../dto/update-booking.dto';

@ApiTags('Host bookings')
@ApiBearerAuth('access-token')
@Controller('host/bookings')
@UseGuards(JwtAuthGuard, BookingRoleGuard)
@Roles('HOST')
export class HostBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.bookings.findMyBookings(user.id, 'host');
  }

  @Get('all')
  @ApiOperation({ summary: 'Read every booking in the table' })
  listAll() {
    return this.bookings.findAllBookings();
  }

  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  receipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.getReceipt(id, user.id, 'HOST');
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.findOne(id, user.id, 'HOST');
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

  @Patch(':id')
  @ApiOperation({ summary: 'Edit a booking on a host listing' })
  patch(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdateBookingDto,
  ) {
    return this.bookings.patchBookingByHost(id, user.id, dto);
  }

  @Patch(':id/status')
  updateStatus(@CurrentUser() user: User, @Param('id') id: string, @Body('status') status: 'CONFIRMED' | 'COMPLETED') {
    return this.bookings.updateStatus(id, user.id, status);
  }
}
