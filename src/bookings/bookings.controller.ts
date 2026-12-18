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
import { CreateBookingDto, CancelBookingDto } from './dto/create-booking.dto';
import {
  GuestBookingsGroupedDto,
  GuestBookingItemDto,
  GetGuestBookingsQueryDto,
} from './dto/guest-bookings.dto';
import {
  HostCancelReservationDto,
  HostCancelReservationResponseDto,
} from './dto/host-cancel.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ConfirmCheckInDto } from './dto/confirm-check-in.dto';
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
  @Get('my-trips')
  @ApiOperation({ summary: 'Alias for grouped user bookings (upcoming, active, recents)' })
  @ApiResponse({ status: 200, type: GuestBookingsGroupedDto })
  myTrips(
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
  @Get(':id/receipt')
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'Get paid booking receipt for the guest, host, or admin' })
  getReceipt(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.getReceipt(id, user.id, user.role);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '4.1 Cancel reservation by booking ID and reopen inventory' })
  @ApiResponse({ status: 200, type: HostCancelReservationResponseDto })
  async cancel(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto?: HostCancelReservationDto & CancelBookingDto,
  ) {
    if (dto?.cancelledBy === 'host' || user.role === 'HOST') {
      return this.bookingsService.hostCancel(id, user.id, dto?.reason);
    }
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
  @ApiOperation({ summary: 'Host initiates guest check-in (triggers guest confirmation request)' })
  checkIn(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: ConfirmCheckInDto,
  ) {
    return this.bookingsService.checkIn(id, user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/confirm-check-in')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Guest confirms physical arrival and completes check-in' })
  confirmCheckIn(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.confirmCheckIn(id, user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HOST', 'ADMIN')
  @Post(':id/check-out')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Host confirms guest check-out (reopens inventory immediately)' })
  checkOut(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bookingsService.checkOut(id, user.id);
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
