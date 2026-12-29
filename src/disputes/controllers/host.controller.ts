import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreateDisputeDto } from '../dto/create-dispute.dto';
import { DisputesService } from '../disputes.service';

@ApiTags('Host Disputes')
@ApiBearerAuth('access-token')
@Controller('host/disputes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostDisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Post()
  create(@CurrentUser() user: User, @Body() dto: CreateDisputeDto) {
    return this.disputes.create(user.id, user.role, dto);
  }

  @Get('my')
  findMine(@CurrentUser() user: User) {
    return this.disputes.findMine(user.id);
  }
}
