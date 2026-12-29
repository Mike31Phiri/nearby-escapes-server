import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreatePayoutDto, ResolvePayoutDto } from '../dto/payout.dto';
import { PayoutsService } from '../payouts.service';

@ApiTags('Admin Payouts')
@ApiBearerAuth('access-token')
@Controller('admin/payouts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminPayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  list() {
    return this.payouts.adminList();
  }

  @Post()
  create(@Body() dto: CreatePayoutDto) {
    return this.payouts.adminCreate(dto);
  }

  @Patch(':id/approve')
  approve(@Param('id') id: string) {
    return this.payouts.adminApprove(id);
  }

  @Patch(':id/reject')
  reject(@Param('id') id: string) {
    return this.payouts.adminReject(id);
  }

  @Patch(':id/resolve')
  resolve(@Param('id') id: string, @Body() dto: ResolvePayoutDto) {
    return this.payouts.adminResolve(id, dto);
  }

  @Patch(':id/paid')
  markPaid(@Param('id') id: string) {
    return this.payouts.adminMarkPaid(id);
  }
}
