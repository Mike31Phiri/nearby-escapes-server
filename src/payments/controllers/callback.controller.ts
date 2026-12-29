import { Body, Controller, HttpCode, HttpStatus, Post, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { PaymentsService } from '../payments.service';

@ApiTags('Payment Callbacks')
@Controller('payments')
export class PaymentCallbackController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post('airtel/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  airtel(@Body() payload: Record<string, any>) {
    return this.payments.handleProviderCallback('airtel', payload);
  }

  @Public()
  @Post('mtn/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  mtn(@Body() payload: Record<string, any>) {
    return this.payments.handleProviderCallback('mtn', payload);
  }

  @Public()
  @Post('eskrow/callback')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  eskrow(@Body() payload: Record<string, any>) {
    return this.payments.handleProviderCallback('eskrow', payload);
  }

  @Public()
  @Post('dpo/webhook')
  @Version(['1', VERSION_NEUTRAL])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'DPO server-to-server webhook' })
  async dpo(@Body() payload: any) {
    await this.payments.handleDpoWebhook(payload);
    return { status: 'success' };
  }
}
