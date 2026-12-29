import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CreateTokenDto } from '../dto/create-token.dto';
import { InitiatePaymentDto } from '../dto/initiate-payment.dto';
import { PayBookingDto } from '../dto/pay-booking.dto';
import { PaymentsService } from '../payments.service';

@ApiTags('Guest Payments')
@ApiBearerAuth('access-token')
@Controller('checkout')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('GUEST')
export class GuestPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  payBooking(@CurrentUser() user: User, @Body() dto: PayBookingDto) {
    return this.payments.payBooking(user, dto);
  }

  @Post('initiate')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  initiate(@CurrentUser() user: User, @Body() dto: InitiatePaymentDto) {
    return this.payments.initiate(user, dto);
  }

  @Post('dpo/initiate')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  initiateDpo(@CurrentUser() user: User, @Body() dto: CreateTokenDto) {
    return this.payments.createDpoPaymentToken(user, dto);
  }

  @Post('dpo/verify')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  verifyDpo(@CurrentUser() user: User, @Body('transToken') transToken: string) {
    return this.payments.verifyDpoPayment(transToken, user);
  }
}
