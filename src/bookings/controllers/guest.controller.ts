import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../auth/guards/optional-jwt-auth.guard';
import { BookingRoleGuard } from '../booking-role.guard';
import { BookingsService } from '../bookings.service';
import { CancelBookingDto } from '../dto/cancel-booking.dto';
import { BookingQueryDto } from '../dto/booking-query.dto';
import { CreateBookingDto } from '../dto/create-booking.dto';
import { UpdateBookingDetailsDto } from '../dto/update-booking-details.dto';
import { GuestBookingsGroupedDto } from '../dto/booking-response.dto';

@ApiTags('Guest bookings')
@ApiBearerAuth('access-token')
@Controller('bookings')
export class GuestBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  // A guest without an account can book. The email sent with the booking is
  // recorded on it and the receipt goes there.
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  @ApiOperation({ summary: 'Create a new booking' })
  create(@CurrentUser() user: User | null, @Body() dto: CreateBookingDto) {
    return this.bookings.create(user?.id, dto);
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Get()
  list(@CurrentUser() user: User, @Query() query: BookingQueryDto) {
    return this.bookings.getGuestBookings(user.id, query);
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Get('grouped')
  @ApiResponse({ status: 200, type: GuestBookingsGroupedDto })
  grouped(@CurrentUser() user: User): Promise<GuestBookingsGroupedDto> {
    return this.bookings.getGuestBookingsGrouped(user.id);
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  receipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.getReceipt(id, user.id, 'CUSTOMER');
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.findOne(id, user.id, 'CUSTOMER');
  }

  // A guest without an account can send details with the booking id.
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Patch(':id')
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({
    summary:
      'Change guest details on an open 10-minute hold. Only a PENDING booking that is not past its window accepts it.',
  })
  updateDetails(
    @CurrentUser() user: User | null,
    @Param('id') id: string,
    @Body() dto: UpdateBookingDetailsDto,
  ) {
    return this.bookings.updateDetails(id, user?.id, dto);
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CancelBookingDto) {
    return this.bookings.cancel(id, user.id, dto?.reason);
  }

  @UseGuards(JwtAuthGuard, BookingRoleGuard)
  @Roles('GUEST')
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookings.releaseHold(id, user.id);
  }
}
