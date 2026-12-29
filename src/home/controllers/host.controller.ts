import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { HomeService } from '../home.service';

@ApiTags('Host Home')
@ApiBearerAuth('access-token')
@Controller('host/home')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostHomeController {
  constructor(private readonly home: HomeService) {}

  @Get()
  get(@CurrentUser() user: User) {
    return this.home.getHostHome(user.id);
  }
}
