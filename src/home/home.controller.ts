import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { HomeService } from './home.service';

@ApiTags('Home')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller()
export class HomeController {
  constructor(private readonly homeService: HomeService) {}

  @Get('home')
  @ApiOperation({ summary: 'Get home page data for the signed-in user role' })
  getHome(@CurrentUser() user: User) {
    return this.homeService.getHome(user);
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Get admin dashboard totals, system health, and recent activity' })
  getAdminHome() {
    return this.homeService.getAdminHome();
  }

  @Get('partner')
  @UseGuards(RolesGuard)
  @Roles('HOST')
  @ApiOperation({ summary: 'Get dashboard totals for the signed-in partner' })
  getPartnerHome(@CurrentUser() user: User) {
    return this.homeService.getPartnerHome(user.id);
  }
}
