import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import {
  GatewayCallback,
  GatewayChargeRequest,
  GatewayChargeResult,
  PaymentGateway,
} from './payment-gateway.types';
import { readGatewayCallback } from './gateway-callback.util';

@Injectable()
export class EskrowService implements PaymentGateway {
  readonly name = 'ESKROW' as const;
  private readonly logger = new Logger(EskrowService.name);
  private readonly initiateUrl: string;
  private readonly apiKey: string;
  private readonly currency: string;

  constructor(config: ConfigService) {
    const apiUrl = (config.get<string>('ESKROW_API_URL') || '').replace(
      /\/$/,
      '',
    );
    const explicitUrl = config.get<string>('ESKROW_INITIATE_URL') || '';
    this.initiateUrl =
      explicitUrl || (apiUrl ? `${apiUrl}/payments/initiate` : '');
    this.apiKey = config.get<string>('ESKROW_API_KEY') || '';
    this.currency = config.get<string>('ESKROW_CURRENCY') || 'ZMW';
  }

  async initiate(request: GatewayChargeRequest): Promise<GatewayChargeResult> {
    if (!this.initiateUrl) {
      throw new BadRequestException('Eskrow is not configured.');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    const response = await axios.post(
      this.initiateUrl,
      {
        reference: request.bookingRef,
        amount: Number((request.amount / 100).toFixed(2)),
        currency: request.currency || this.currency,
        customerName: request.customer.name,
        customerPhone: request.customer.phone,
        customerEmail: request.customer.email,
        callbackUrl: request.callbackUrl,
        returnUrl: request.callbackUrl,
      },
      { headers },
    );

    const data = response.data ?? {};
    const payload = data.data ?? {};
    const paymentUrl =
      data.paymentUrl ||
      data.checkoutUrl ||
      data.redirectUrl ||
      data.url ||
      payload.paymentUrl ||
      payload.checkoutUrl ||
      payload.redirectUrl ||
      payload.url;
    const reference =
      data.reference ||
      data.transactionId ||
      data.id ||
      payload.reference ||
      payload.transactionId ||
      payload.id;

    if (!paymentUrl && !reference) {
      const message = 'Eskrow did not return a payment link or reference.';
      this.logger.error(`Eskrow initiation failed: ${message}`);
      throw new Error(message);
    }

    return {
      providerRef: String(reference || request.bookingRef),
      paymentUrl: paymentUrl ? String(paymentUrl) : undefined,
      message: paymentUrl
        ? 'Continue on the Eskrow payment page to finish the payment.'
        : 'Eskrow received the payment request. Check the Eskrow app or your phone to finish the payment.',
    };
  }

  parseCallback(payload: Record<string, any>): GatewayCallback {
    return readGatewayCallback(payload, [
      'reference',
      'transactionId',
      'transaction_id',
      'id',
    ]);
  }
}
