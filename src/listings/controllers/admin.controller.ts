import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UpdateListingStatusDto } from '../dto/catalogue.dto';
import { ListingsService } from '../listings.service';

@ApiTags('Admin Listings')
@ApiBearerAuth('access-token')
@Controller('admin/listings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  list(
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('city') city?: string,
    @Query('partnerId') partnerId?: string,
  ) {
    return this.listings.adminFindAll({ type, status, city, partnerId });
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.listings.adminFindById(id);
  }

  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body() dto: UpdateListingStatusDto) {
    return this.listings.adminUpdateListingStatus(id, dto.status);
  }
}
