import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { PayoutsService } from '../payouts.service';

@ApiTags('Host Payouts')
@ApiBearerAuth('access-token')
@Controller('host/payouts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostPayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.payouts.hostList(user.id);
  }

  @Get(':id')
  get(@CurrentUser() user: User, @Param('id') id: string) {
    return this.payouts.hostGet(user.id, id);
  }
}
