import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { User } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BookingRoleGuard } from '../bookings/booking-role.guard';
import { AdminBookingsService } from './admin.service';
import { CancelBookingDto } from '../bookings/dto/cancel-booking.dto';
import { CreateBookingDto } from '../bookings/dto/create-booking.dto';
import { UpdateBookingDto } from '../bookings/dto/update-booking.dto';

@ApiTags('Admin bookings')
@ApiBearerAuth('access-token')
@Controller('bookings/admin')
@UseGuards(JwtAuthGuard, BookingRoleGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminBookingsController {
  constructor(private readonly bookings: AdminBookingsService) {}

  @Get()
  @ApiOperation({ summary: 'List all bookings for administrators' })
  list() {
    return this.bookings.list();
  }

  @Get('deleted')
  @ApiOperation({ summary: 'List soft-deleted bookings' })
  listDeleted() {
    return this.bookings.listDeleted();
  }

  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  receipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.receipt(id, user.id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.findOne(id, user.id);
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
  @ApiOperation({ summary: 'Rebook a failed booking for its original guest' })
  rebook(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CreateBookingDto) {
    return this.bookings.rebook(id, user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Patch an existing booking' })
  patch(@Param('id') id: string, @Body() dto: UpdateBookingDto) {
    return this.bookings.patch(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft-delete a booking' })
  delete(@Param('id') id: string) {
    return this.bookings.delete(id);
  }
}

