import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { HomeService } from '../home.service';

@ApiTags('Guest Home')
@ApiBearerAuth('access-token')
@Controller('home')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('GUEST')
export class GuestHomeController {
  constructor(private readonly home: HomeService) {}

  @Get()
  get(@CurrentUser() user: User) {
    return this.home.getGuestHome(user.id);
  }
}
