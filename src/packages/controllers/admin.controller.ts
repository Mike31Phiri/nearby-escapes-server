import { Body, Controller, Delete, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreatePackageDto, UpdatePackageDto } from '../dto/packages.dto';
import { PackagesService } from '../packages.service';

@ApiTags('Admin Packages')
@ApiBearerAuth('access-token')
@Controller('admin/packages')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Post()
  @ApiOperation({ summary: 'Create an unpublished curated package' })
  create(@CurrentUser() user: User, @Body() dto: CreatePackageDto) {
    return this.packages.create(user.id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit an unpublished curated package' })
  update(@Param('id') id: string, @Body() dto: UpdatePackageDto) {
    return this.packages.update(id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish a package' })
  publish(@Param('id') id: string) {
    return this.packages.publish(id);
  }

  @Post(':id/unpublish')
  @ApiOperation({ summary: 'Take a package off sale' })
  unpublish(@Param('id') id: string) {
    return this.packages.unpublish(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive a package with no active bookings' })
  remove(@Param('id') id: string) {
    return this.packages.remove(id);
  }
}
