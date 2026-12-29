import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { HomeService } from '../home.service';

@ApiTags('Admin Home')
@ApiBearerAuth('access-token')
@Controller('admin/home')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminHomeController {
  constructor(private readonly home: HomeService) {}

  @Get()
  get() {
    return this.home.getAdminHome();
  }
}
