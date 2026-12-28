import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  Version,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDetailsDto } from './dto/update-booking-details.dto';
import {
  GuestBookingsGroupedDto,
  GuestBookingItemDto,
  GetGuestBookingsQueryDto,
} from './dto/guest-bookings.dto';
import {
  CancelBookingDto,
  CancelBookingResponseDto,
} from './dto/cancel-booking.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { User } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('Bookings')
@ApiBearerAuth('access-token')
@Controller('bookings')
export class BookingsController {
  constructor(private bookingsService: BookingsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  @ApiOperation({ summary: 'Create a new booking' })
  create(@CurrentUser() user: User | null, @Body() dto: CreateBookingDto) {
    return this.bookingsService.create(user?.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('grouped')
  @ApiOperation({
    summary: 'Get user bookings grouped into upcoming, active, recent, and cancelled',
  })
  @ApiResponse({ status: 200, type: GuestBookingsGroupedDto })
  groupedBookings(
    @CurrentUser() user: User,
  ): Promise<GuestBookingsGroupedDto> {
    return this.bookingsService.getGuestBookingsGrouped(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  @ApiOperation({ summary: "User's bookings with optional category filtering (upcoming, active, recent, all)" })
  @ApiResponse({ status: 200, type: [GuestBookingItemDto] })
  myBookings(
    @CurrentUser() user: User,
    @Query() query: GetGuestBookingsQueryDto & { as?: string },
  ) {
    if (query.as === 'host') {
      return this.bookingsService.findMyBookings(user.id, 'host');
    }
    return this.bookingsService.getGuestBookings(user.id, query);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  @ApiOperation({ summary: 'Single booking detail' })
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.findOne(id, user.id, user.role);
  }

  @UseGuards(JwtAuthGuard)
<<<<<<< HEAD
=======
  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'Get paid booking receipt for the guest, host, or admin' })
  getReceipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.getReceipt(id, user.id, user.role);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Patch(':id')
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({
    summary:
      'Change guest details on an open 10-minute hold. A guest without an account can send the email here; it is recorded on the booking. Only a PENDING booking that is not past its window accepts it.',
  })
  updateDetails(
    @CurrentUser() user: User | null,
    @Param('id') id: string,
    @Body() dto: UpdateBookingDetailsDto,
  ) {
    return this.bookingsService.updateDetails(id, user?.id, dto);
  }

  @UseGuards(JwtAuthGuard)
>>>>>>> 6de13616a8d523a963f78d88985cc022f8ce4dd5
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cancel a booking and reopen inventory. The guest, the host, or an admin can call it; the actor is taken from the token and written to the logs. :id accepts the booking id or the booking reference.',
  })
  @ApiResponse({ status: 200, type: CancelBookingResponseDto })
  cancel(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto?: CancelBookingDto,
  ) {
<<<<<<< HEAD
    if (user.role === 'HOST' || user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
      return this.bookingsService.hostCancel(id, user.id, dto?.reason);
    }
=======
>>>>>>> 301cb435aec5cb80879f7dcec7170c526483ef7f
    return this.bookingsService.cancel(id, user.id, dto?.reason);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Release a 10-minute hold early if user leaves checkout' })
  releaseHold(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.releaseHold(id, user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/check-in')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Host checks in a booking. :id accepts the booking id or the booking reference.',
  })
  checkIn(
    @CurrentUser() user: User,
    @Param('id') idOrBookingRef: string,
  ) {
<<<<<<< HEAD
    return this.bookingsService.checkIn(id, user.id, dto);
=======
    return this.bookingsService.checkIn(idOrBookingRef, user.id);
>>>>>>> 301cb435aec5cb80879f7dcec7170c526483ef7f
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/check-out')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Host confirms guest check-out (reopens inventory immediately). :id accepts the booking id or the booking reference.',
  })
  checkOut(
    @CurrentUser() user: User,
    @Param('id') idOrBookingRef: string,
  ) {
    return this.bookingsService.checkOut(idOrBookingRef, user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST')
  @Patch(':id/status')
  @ApiOperation({ summary: 'Confirm/complete booking (host)' })
  updateStatus(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body('status') status: 'CONFIRMED' | 'COMPLETED',
  ) {
    return this.bookingsService.updateStatus(id, user.id, status);
  }
}
