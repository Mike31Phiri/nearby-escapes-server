import { BadRequestException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

describe('PaymentsService', () => {
  let prisma: any;
  let dpo: any;
  let airtel: any;
  let mtn: any;
  let eskrow: any;
  let service: PaymentsService;
  const user = {
    id: 'u1',
    email: 'u@example.com',
    role: 'CUSTOMER',
  } as any;
  const dto = (provider: string) =>
    ({
      provider,
      bookingRef: 'NE-1',
      amount: 10000,
      currency: 'ZMW',
      customer: { name: 'Ada', phone: '0977123456', email: 'ada@example.com' },
      listing: { id: 'l1', name: 'Stay', type: 'stay' },
      details: { guests: 1 },
    }) as any;
  const target = {
    booking: { id: 'b1', guestId: 'u1', amount: 10000, currency: 'ZMW' },
    packageBooking: null,
    amount: 10000,
    currency: 'ZMW',
  };

  beforeEach(() => {
    prisma = {
      booking: { update: jest.fn().mockResolvedValue({}) },
      payment: { upsert: jest.fn().mockResolvedValue({}) },
      packagePayment: { upsert: jest.fn().mockResolvedValue({}) },
    };
    dpo = {
      createPaymentToken: jest.fn().mockResolvedValue({ success: true, transToken: 't1' }),
      resolvePaymentTarget: jest.fn().mockResolvedValue(target),
    };
    airtel = {
      initiate: jest
        .fn()
        .mockResolvedValue({ providerRef: 'a1', message: 'Approve the Airtel Money prompt on your phone.' }),
    };
    mtn = {
      initiate: jest
        .fn()
        .mockResolvedValue({ providerRef: 'm1', message: 'Approve the MTN MoMo prompt on your phone.' }),
    };
    eskrow = {
      initiate: jest.fn().mockResolvedValue({
        providerRef: 'e1',
        paymentUrl: 'https://pay.eskrow.test/e1',
        message: 'Continue on the Eskrow payment page to finish the payment.',
      }),
    };
    prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
    service = new PaymentsService(
      { get: jest.fn().mockReturnValue('') } as any,
      prisma,
      dpo,
      airtel,
      mtn,
      eskrow,
    );
    jest.clearAllMocks();
  });

  it('delegates a DPO choice to the DPO service', async () => {
    await expect(service.initiate(user, dto('dpo'))).resolves.toEqual({
      success: true,
      transToken: 't1',
    });
    expect(dpo.createPaymentToken).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ provider: 'dpo' }),
    );
    expect(prisma.payment.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['airtel', 'AIRTEL', 'a1'],
    ['Airtel Money', 'AIRTEL', 'a1'],
    ['mtn momo', 'MTN', 'm1'],
    ['eskrow', 'ESKROW', 'e1'],
  ])('starts %s on the chosen gateway and saves its reference', async (input, name, ref) => {
    const result = await service.initiate(user, dto(input));
    expect(result).toEqual(
      expect.objectContaining({ success: true, provider: name, providerRef: ref }),
    );
    expect(prisma.booking.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
      data: { transToken: ref },
    });
    expect(prisma.payment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bookingId: 'b1' },
        update: expect.objectContaining({ provider: name, status: 'UNPAID' }),
      }),
    );
  });

  it('rejects an unknown provider', async () => {
    await expect(service.initiate(user, dto('paypal'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('turns a gateway error into a bad request and writes no reference', async () => {
    airtel.initiate.mockRejectedValue(new Error('gateway down'));
    await expect(service.initiate(user, dto('airtel'))).rejects.toThrow(
      'Payment initialization failed: gateway down',
    );
    expect(prisma.booking.update).not.toHaveBeenCalled();
    expect(prisma.payment.upsert).not.toHaveBeenCalled();
  });
});
