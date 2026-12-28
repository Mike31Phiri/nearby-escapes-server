import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  UseGuards,
  Version,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { DpoService } from './dpo.service';
import { PaymentsService } from './payments.service';
import { CreateTokenDto } from './dto/create-token.dto';
import { InitiatePaymentDto } from './dto/initiate-payment.dto';
import { PayBookingDto } from './dto/pay-booking.dto';
import { CreateBookingDto } from '../bookings/dto/create-booking.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { User } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private dpoService: DpoService,
    private paymentsService: PaymentsService,
  ) {}

  /**
   * Pay an existing booking. The body holds the booking id or reference, the
   * provider, and the mobile money phone or account details when needed.
   * POST /api/payments
   */
  @UseGuards(JwtAuthGuard)
  @Post()
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Pay an existing booking' })
  @ApiBearerAuth('access-token')
  async payBooking(@CurrentUser() user: User, @Body() dto: PayBookingDto) {
    return this.paymentsService.payBooking(user, dto);
  }

  /**
   * Initiate a payment with the gateway the guest chose.
   * POST /api/payments/initiate
   */
  @UseGuards(JwtAuthGuard)
  @Post('initiate')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Initiate a payment (provider: dpo, airtel, mtn or eskrow)',
  })
  @ApiBearerAuth('access-token')
  async initiatePayment(
    @CurrentUser() user: User,
    @Body() dto: InitiatePaymentDto,
  ) {
    return this.paymentsService.initiate(user, dto);
  }

  /** Payments that arrived after their hold closed. Admin review. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('late')
  @Version(['1', VERSION_NEUTRAL])
  @ApiOperation({ summary: 'List late, unattached successful payments' })
  @ApiBearerAuth('access-token')
  async listLatePayments() {
    return this.paymentsService.listLatePayments();
  }

  /**
   * Admin rebooking for one late payment. It creates a new booking with a new
   * booking id, attaches the payment and confirms the booking.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Post(':id/rebook')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Rebook a late payment onto a new booking' })
  @ApiBearerAuth('access-token')
  async rebookLatePayment(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CreateBookingDto,
  ) {
    return this.paymentsService.rebookLatePayment(user.id, id, dto);
  }

  // ── Mobile money and Eskrow callbacks ─────────────────────────────────────

  /** POST /api/payments/airtel/callback */
  @Public()
  @Post('airtel/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Airtel Money result callback' })
  async airtelCallback(@Body() payload: Record<string, any>) {
    return this.paymentsService.handleProviderCallback('airtel', payload);
  }

  /** POST /api/payments/mtn/callback */
  @Public()
  @Post('mtn/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'MTN MoMo result callback' })
  async mtnCallback(@Body() payload: Record<string, any>) {
    return this.paymentsService.handleProviderCallback('mtn', payload);
  }

  /** POST /api/payments/eskrow/callback */
  @Public()
  @Post('eskrow/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Eskrow result callback' })
  async eskrowCallback(@Body() payload: Record<string, any>) {
    return this.paymentsService.handleProviderCallback('eskrow', payload);
  }

  // ── DPO Group Gateway Endpoints ──────────────────────────────────────────

  /**
   * DPO Step 1: Initiate DPO Payment
   * POST /api/payments/dpo/initiate
   */
  @UseGuards(JwtAuthGuard)
  @Post('dpo/initiate')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Initiate DPO Group PayPage token' })
  @ApiBearerAuth('access-token')
  async initiateDpoPayment(
    @CurrentUser() user: User,
    @Body() dto: CreateTokenDto,
  ) {
    return this.dpoService.createPaymentToken(user, dto);
  }

  /**
   * DPO Step 2: Verify DPO Payment
   * POST /api/payments/dpo/verify or GET /api/payments/dpo/verify/:transToken
   */
  @UseGuards(JwtAuthGuard)
  @Post('dpo/verify')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify DPO transaction status via transToken' })
  @ApiBearerAuth('access-token')
  async verifyDpoPayment(
    @CurrentUser() user: User,
    @Body('transToken') transToken: string,
  ): Promise<Record<string, unknown>> {
    return this.dpoService.verifyPayment(transToken, user) as Promise<
      Record<string, unknown>
    >;
  }

  /**
   * DPO Step 3: Server-to-server IPN webhook callback
   * POST /api/payments/dpo/webhook
   */
  @Public()
  @Post('dpo/webhook')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'DPO IPN server-to-server webhook callback' })
  async handleDpoWebhook(@Body() payload: any) {
    await this.dpoService.handleCallback(payload);
    return { status: 'success' };
  }
}
