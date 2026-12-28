import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BookingRoleGuard } from '../bookings/booking-role.guard';
import type { User } from '@prisma/client';
import { CancelBookingDto } from '../bookings/dto/cancel-booking.dto';
import { HostBookingsService } from './host.service';

@ApiTags('Host bookings')
@ApiBearerAuth('access-token')
@Controller('bookings/host')
@UseGuards(JwtAuthGuard, BookingRoleGuard)
@Roles('HOST')
export class HostBookingsController {
  constructor(private readonly bookings: HostBookingsService) {}

  @Get()
  @ApiOperation({ summary: 'List the signed-in host’s bookings' })
  list(@CurrentUser() user: User) {
    return this.bookings.list(user.id);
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

  @Patch(':id/status')
  updateStatus(@CurrentUser() user: User, @Param('id') id: string, @Body('status') status: 'CONFIRMED' | 'COMPLETED') {
    return this.bookings.updateStatus(id, user.id, status);
  }
}

