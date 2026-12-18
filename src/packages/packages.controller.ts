import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BookPackageDto, CreatePackageDto, UpdatePackageDto } from './dto/packages.dto';
import { PackagesService } from './packages.service';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('Packages')
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List published curated packages' })
  list() {
    return this.packages.listPublished();
  }

  @UseGuards(JwtAuthGuard)
  @Get('bookings/:bookingRef')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get a package booking for its guest, included hosts, or admin' })
  getBooking(
    @CurrentUser() user: User,
    @Param('bookingRef') bookingRef: string,
  ) {
    return this.packages.findBooking(bookingRef, user.id, user.role);
  }

  @UseGuards(JwtAuthGuard)
  @Post('bookings/:bookingRef/release')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Release a pending package hold and every inclusion together' })
  releaseHold(
    @CurrentUser() user: User,
    @Param('bookingRef') bookingRef: string,
  ) {
    return this.packages.releaseHold(bookingRef, user.id);
  }

  @Public()
  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Get a published package and its fixed inclusions' })
  findOne(@Param('idOrSlug') idOrSlug: string) {
    return this.packages.findPublished(idOrSlug);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Post(':idOrSlug/book')
  @ApiOperation({ summary: 'Reserve every package inclusion under one 10-minute payment hold' })
  book(
    @CurrentUser() user: User | null,
    @Param('idOrSlug') idOrSlug: string,
    @Body() dto: BookPackageDto,
  ) {
    return this.packages.book(user?.id, idOrSlug, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @Post()
  @ApiOperation({ summary: 'Create an unpublished curated package (admin only)' })
  create(@CurrentUser() user: User, @Body() dto: CreatePackageDto) {
    return this.packages.create(user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @Patch(':id')
  @ApiOperation({ summary: 'Edit an unpublished curated package (admin only)' })
  update(@Param('id') id: string, @Body() dto: UpdatePackageDto) {
    return this.packages.update(id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish a package (admin only)' })
  publish(@Param('id') id: string) {
    return this.packages.publish(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @Post(':id/unpublish')
  @ApiOperation({ summary: 'Take a package off sale (admin only)' })
  unpublish(@Param('id') id: string) {
    return this.packages.unpublish(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiBearerAuth('access-token')
  @Delete(':id')
  @ApiOperation({ summary: 'Archive a package with no active bookings (admin only)' })
  remove(@Param('id') id: string) {
    return this.packages.remove(id);
  }
}
