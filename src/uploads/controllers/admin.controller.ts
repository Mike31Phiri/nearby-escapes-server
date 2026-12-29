import { Controller, Delete, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UploadsService } from '../uploads.service';

@ApiTags('Admin Uploads')
@ApiBearerAuth('access-token')
@Controller('admin/uploads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Delete(':key')
  deletePhoto(@Param('key') key: string) {
    return this.uploads.deletePhoto(decodeURIComponent(key));
  }
}
