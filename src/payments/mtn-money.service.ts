import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { randomUUID } from 'node:crypto';
import {
  GatewayCallback,
  GatewayChargeRequest,
  GatewayChargeResult,
  PaymentGateway,
} from './payment-gateway.types';
import { readGatewayCallback } from './gateway-callback.util';
import { toZambianLocalMsisdn } from './phone.util';

@Injectable()
export class MtnMoneyService implements PaymentGateway {
  readonly name = 'MTN' as const;
  private readonly logger = new Logger(MtnMoneyService.name);
  private readonly baseUrl: string;
  private readonly subscriptionKey: string;
  private readonly apiUser: string;
  private readonly apiKey: string;
  private readonly targetEnvironment: string;
  private readonly currency: string;
  private token = '';
  private tokenExpiresAt = 0;

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('MTN_MOMO_BASE_URL') ||
      'https://sandbox.momodeveloper.mtn.com'
    ).replace(/\/$/, '');
    this.subscriptionKey =
      config.get<string>('MTN_MOMO_SUBSCRIPTION_KEY') || '';
    this.apiUser = config.get<string>('MTN_MOMO_API_USER') || '';
    this.apiKey = config.get<string>('MTN_MOMO_API_KEY') || '';
    this.targetEnvironment =
      config.get<string>('MTN_MOMO_TARGET_ENVIRONMENT') || 'sandbox';
    this.currency = config.get<string>('MTN_MOMO_CURRENCY') || 'ZMW';
  }

  async initiate(request: GatewayChargeRequest): Promise<GatewayChargeResult> {
    const local = toZambianLocalMsisdn(request.customer.phone);
    if (!local) {
      throw new BadRequestException('Enter a valid 9-digit MTN MoMo number.');
    }
    if (!this.subscriptionKey) {
      throw new BadRequestException('MTN MoMo is not configured.');
    }

    const token = await this.getToken();
    const referenceId = randomUUID();

    await axios.post(
      `${this.baseUrl}/collection/v1_0/requesttopay`,
      {
        amount: (request.amount / 100).toFixed(2),
        currency: request.currency || this.currency,
        externalId: request.bookingRef,
        payer: {
          partyIdType: 'MSISDN',
          partyId: `260${local}`,
        },
        payerMessage: `Nearby Escapes ${request.bookingRef}`,
        payeeNote: `Booking ${request.bookingRef}`,
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Reference-Id': referenceId,
          'X-Target-Environment': this.targetEnvironment,
          'Ocp-Apim-Subscription-Key': this.subscriptionKey,
          Authorization: `Bearer ${token}`,
        },
      },
    );

    return {
      providerRef: referenceId,
      message: 'Approve the MTN MoMo prompt on your phone.',
    };
  }

  parseCallback(payload: Record<string, any>): GatewayCallback {
    return readGatewayCallback(payload, [
      'referenceId',
      'reference_id',
      'transactionId',
      'id',
    ]);
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }
    if (!this.apiUser || !this.apiKey) {
      throw new BadRequestException('MTN MoMo is not configured.');
    }

    const auth = Buffer.from(`${this.apiUser}:${this.apiKey}`).toString(
      'base64',
    );
    const response = await axios.post(
      `${this.baseUrl}/collection/token/`,
      undefined,
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Ocp-Apim-Subscription-Key': this.subscriptionKey,
        },
      },
    );

    const token = response.data?.access_token;
    if (!token) throw new Error('MTN MoMo authentication failed.');

    this.token = token;
    this.tokenExpiresAt =
      Date.now() + Number(response.data?.expires_in ?? 3600) * 1000;
    return token;
  }
}
