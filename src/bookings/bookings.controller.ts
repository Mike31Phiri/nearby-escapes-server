import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BookingRoleGuard } from './booking-role.guard';
import type { User } from '@prisma/client';
import { CreateBookingDto } from './dto/create-booking.dto';
import { BookingQueryDto } from './dto/booking-query.dto';
import { GuestBookingsGroupedDto } from './dto/booking-response.dto';
import { CancelBookingDto } from './dto/cancel-booking.dto';
import { BookingsService } from './bookings.service';
import { BookingPaymentService } from './services/booking-payment.service';

@ApiTags('Guest bookings')
@ApiBearerAuth('access-token')
@Controller('bookings')
@UseGuards(JwtAuthGuard, BookingRoleGuard)
@Roles('CUSTOMER')
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly payments: BookingPaymentService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a booking as the signed-in guest' })
  create(@CurrentUser() user: User, @Body() dto: CreateBookingDto) {
    return this.payments.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List the signed-in guest’s bookings' })
  list(@CurrentUser() user: User, @Query() query: BookingQueryDto) {
    return this.bookings.getGuestBookings(user.id, query);
  }

  @Get('grouped')
  @ApiOperation({ summary: 'Get guest bookings grouped by trip status' })
  @ApiResponse({ status: 200, type: GuestBookingsGroupedDto })
  grouped(@CurrentUser() user: User): Promise<GuestBookingsGroupedDto> {
    return this.bookings.getGuestBookingsGrouped(user.id);
  }

  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  receipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.getReceipt(id, user.id, 'CUSTOMER');
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.findOne(id, user.id, 'CUSTOMER');
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CancelBookingDto) {
    return this.bookings.cancel(id, user.id, dto?.reason);
  }

  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.releaseHold(id, user.id);
  }

}
