import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { BookPackageDto } from '../dto/packages.dto';
import { PackagesService } from '../packages.service';

@ApiTags('Guest Packages')
@Controller('packages')
export class GuestPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List published curated packages' })
  list() {
    return this.packages.listPublished();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Get('bookings/:bookingRef')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get a package booking for its guest' })
  getBooking(
    @CurrentUser() user: User,
    @Param('bookingRef') bookingRef: string,
  ) {
    return this.packages.findBooking(bookingRef, user.id, user.role);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('GUEST')
  @Post('bookings/:bookingRef/release')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Release a pending package hold' })
  releaseHold(
    @CurrentUser() user: User,
    @Param('bookingRef') bookingRef: string,
  ) {
    return this.packages.releaseHold(bookingRef, user.id);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get a published package' })
  findOne(@Param('id') id: string) {
    return this.packages.findPublished(id);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Post(':id/book')
  @ApiOperation({ summary: 'Reserve a package under one payment hold' })
  book(
    @CurrentUser() user: User | null,
    @Param('id') id: string,
    @Body() dto: BookPackageDto,
  ) {
    return this.packages.book(user?.id, id, dto);
  }
}
