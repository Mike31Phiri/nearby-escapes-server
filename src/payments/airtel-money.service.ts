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
export class AirtelMoneyService implements PaymentGateway {
  readonly name = 'AIRTEL' as const;
  private readonly logger = new Logger(AirtelMoneyService.name);
  private readonly baseUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly country: string;
  private readonly currency: string;
  private token = '';
  private tokenExpiresAt = 0;

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('AIRTEL_MONEY_BASE_URL') ||
      'https://openapiuat.airtel.africa'
    ).replace(/\/$/, '');
    this.clientId = config.get<string>('AIRTEL_MONEY_CLIENT_ID') || '';
    this.clientSecret =
      config.get<string>('AIRTEL_MONEY_CLIENT_SECRET') || '';
    this.country = config.get<string>('AIRTEL_MONEY_COUNTRY') || 'ZM';
    this.currency = config.get<string>('AIRTEL_MONEY_CURRENCY') || 'ZMW';
  }

  async initiate(request: GatewayChargeRequest): Promise<GatewayChargeResult> {
    const msisdn = toZambianLocalMsisdn(request.customer.phone);
    if (!msisdn) {
      throw new BadRequestException(
        'Enter a valid 9-digit Airtel Money number.',
      );
    }

    const token = await this.getToken();
    const currency = request.currency || this.currency;
    const transactionId = randomUUID();
    const amount = Number((request.amount / 100).toFixed(2));

    const response = await axios.post(
      `${this.baseUrl}/merchant/v1/payments/`,
      {
        reference: `Nearby Escapes ${request.bookingRef}`,
        subscriber: {
          country: this.country,
          currency,
          msisdn,
        },
        transaction: {
          amount,
          country: this.country,
          currency,
          id: transactionId,
        },
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Accept: '*/*',
          'X-Country': this.country,
          'X-Currency': currency,
          Authorization: `Bearer ${token}`,
        },
      },
    );

    const body = response.data;
    const transaction = body?.data?.transaction ?? body?.transaction ?? {};
    const status = body?.status;
    const ok =
      status?.success !== false &&
      (!status?.code || String(status.code) === '200');
    if (!ok) {
      const message =
        status?.message || 'Airtel Money rejected the payment request.';
      this.logger.error(`Airtel Money initiation failed: ${message}`);
      throw new Error(message);
    }

    const providerRef = String(
      transaction.id || transaction.transactionId || transactionId,
    );

    return {
      providerRef,
      message: 'Approve the Airtel Money prompt on your phone.',
    };
  }

  parseCallback(payload: Record<string, any>): GatewayCallback {
    return readGatewayCallback(payload, [
      'id',
      'transactionId',
      'transaction_id',
      'airtelMoneyId',
    ]);
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }
    if (!this.clientId || !this.clientSecret) {
      throw new BadRequestException('Airtel Money is not configured.');
    }

    const response = await axios.post(
      `${this.baseUrl}/auth/oauth2/token`,
      {
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'client_credentials',
      },
      { headers: { 'Content-Type': 'application/json', Accept: '*/*' } },
    );

    const token = response.data?.access_token;
    if (!token) throw new Error('Airtel Money authentication failed.');

    this.token = token;
    this.tokenExpiresAt =
      Date.now() + Number(response.data?.expires_in ?? 3600) * 1000;
    return token;
  }
}
