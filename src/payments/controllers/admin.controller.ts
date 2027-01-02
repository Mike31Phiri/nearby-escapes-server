import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { RefundLatePaymentDto } from '../dto/refund-late-payment.dto';
import { PaymentsService } from '../payments.service';

@ApiTags('Admin Payments')
@ApiBearerAuth('access-token')
@Controller('admin/payments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('late')
  @Version(['1', VERSION_NEUTRAL])
  listLate() {
    return this.payments.listLatePayments();
  }

  @Post(':id/rebook')
  @HttpCode(HttpStatus.OK)
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'Rebook a failed booking on a late payment' })
  rebook(@CurrentUser() user: User, @Param('id') id: string) {
    return this.payments.rebookLatePayment(id, user.id);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'Refund a late payment instead of rebooking' })
  refund(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: RefundLatePaymentDto,
  ) {
    return this.payments.refundLatePayment(id, user.id, dto?.reason);
  }
}
