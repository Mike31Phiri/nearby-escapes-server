import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreateListingDto, UpdateListingDto, UpdateListingStatusDto } from '../dto/catalogue.dto';
import { ListingsService } from '../listings.service';

@ApiTags('Host Listings')
@ApiBearerAuth('access-token')
@Controller('host/listings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  list(@CurrentUser() user: any, @Query('status') status?: string) {
    return this.listings.myListings(user, status);
  }

  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.listings.findMyListing(id, user);
  }

  @Post()
  create(@CurrentUser() user: any, @Body() dto: CreateListingDto) {
    return this.listings.create(user, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingDto,
  ) {
    return this.listings.update(id, user, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateListingStatusDto,
  ) {
    return this.listings.updateMyListingStatus(id, user, dto.status);
  }

  @Delete(':id')
  remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.listings.remove(id, user);
  }
}
