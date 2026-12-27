import { BadRequestException } from '@nestjs/common';
import axios from 'axios';
import { AirtelMoneyService } from './airtel-money.service';
import { MtnMoneyService } from './mtn-money.service';
import { EskrowService } from './eskrow.service';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

const config = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as any;

const request = {
  bookingRef: 'NE-1',
  amount: 150000, // K1,500.00
  currency: 'ZMW',
  customer: { name: 'Ada', phone: '0977123456', email: 'ada@example.com' },
  callbackUrl: 'https://app.test/checkout/confirmation',
};

describe('Payment gateway initiation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks Airtel Money for a token and sends the payment request', async () => {
    (axios.post as jest.Mock)
      .mockResolvedValueOnce({ data: { access_token: 'tok', expires_in: 3600 } })
      .mockResolvedValueOnce({
        data: { status: { success: true, code: '200' }, data: { transaction: { id: 'TX1' } } },
      });
    const service = new AirtelMoneyService(
      config({
        AIRTEL_MONEY_CLIENT_ID: 'id',
        AIRTEL_MONEY_CLIENT_SECRET: 'secret',
      }),
    );

    const result = await service.initiate(request);

    expect(result.providerRef).toBe('TX1');
    expect(axios.post).toHaveBeenNthCalledWith(
      1,
      'https://openapiuat.airtel.africa/auth/oauth2/token',
      expect.objectContaining({ client_id: 'id', grant_type: 'client_credentials' }),
      expect.anything(),
    );
    const [url, body, options] = (axios.post as jest.Mock).mock.calls[1];
    expect(url).toBe('https://openapiuat.airtel.africa/merchant/v1/payments/');
    expect(body.subscriber).toEqual({ country: 'ZM', currency: 'ZMW', msisdn: '977123456' });
    expect(body.transaction).toEqual(
      expect.objectContaining({ amount: 1500, country: 'ZM', currency: 'ZMW' }),
    );
    expect(options.headers.Authorization).toBe('Bearer tok');
    expect(options.headers['X-Country']).toBe('ZM');
  });

  it('rejects an invalid Airtel phone number before any request', async () => {
    const service = new AirtelMoneyService(config({}));
    await expect(
      service.initiate({ ...request, customer: { name: 'Ada', phone: '123' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('sends one MTN MoMo request to pay and returns its reference id', async () => {
    (axios.post as jest.Mock)
      .mockResolvedValueOnce({ data: { access_token: 'mtn-token', expires_in: 3600 } })
      .mockResolvedValueOnce({ data: '' });
    const service = new MtnMoneyService(
      config({
        MTN_MOMO_SUBSCRIPTION_KEY: 'key',
        MTN_MOMO_API_USER: 'user',
        MTN_MOMO_API_KEY: 'secret',
      }),
    );

    const result = await service.initiate(request);

    expect(result.providerRef).toMatch(/^[0-9a-f-]{36}$/);
    const [url, body, options] = (axios.post as jest.Mock).mock.calls[1];
    expect(url).toBe('https://sandbox.momodeveloper.mtn.com/collection/v1_0/requesttopay');
    expect(body).toEqual(
      expect.objectContaining({
        amount: '1500.00',
        currency: 'ZMW',
        externalId: 'NE-1',
        payer: { partyIdType: 'MSISDN', partyId: '260977123456' },
      }),
    );
    expect(options.headers['X-Reference-Id']).toBe(result.providerRef);
    expect(options.headers['X-Target-Environment']).toBe('sandbox');
    expect(options.headers.Authorization).toBe('Bearer mtn-token');
  });

  it('starts an Eskrow payment and returns its checkout link', async () => {
    (axios.post as jest.Mock).mockResolvedValueOnce({
      data: { checkoutUrl: 'https://pay.eskrow.test/x', reference: 'ESK-1' },
    });
    const service = new EskrowService(
      config({ ESKROW_API_URL: 'https://api.eskrow.test', ESKROW_API_KEY: 'k' }),
    );

    const result = await service.initiate(request);

    expect(result).toEqual(
      expect.objectContaining({
        providerRef: 'ESK-1',
        paymentUrl: 'https://pay.eskrow.test/x',
      }),
    );
    const [url, body, options] = (axios.post as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.eskrow.test/payments/initiate');
    expect(body).toEqual(
      expect.objectContaining({
        reference: 'NE-1',
        amount: 1500,
        currency: 'ZMW',
        customerPhone: '0977123456',
      }),
    );
    expect(options.headers.Authorization).toBe('Bearer k');
  });

  it('reports a missing Eskrow configuration', async () => {
    const service = new EskrowService(config({}));
    await expect(service.initiate(request)).rejects.toThrow('Eskrow is not configured.');
  });
});
