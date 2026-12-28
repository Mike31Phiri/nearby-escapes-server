import { BadRequestException, ConflictException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

describe('PaymentsService', () => {
  let prisma: any;
  let dpo: any;
  let airtel: any;
  let mtn: any;
  let eskrow: any;
  let bookings: any;
  let outbox: any;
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
    bookings = {
      create: jest.fn(),
      cancel: jest.fn().mockResolvedValue({}),
    };
    outbox = { record: jest.fn().mockResolvedValue({}) };
    prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
    service = new PaymentsService(
      { get: jest.fn().mockReturnValue('') } as any,
      prisma,
      dpo,
      airtel,
      mtn,
      eskrow,
      bookings,
      outbox,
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

  it('rebooks a late payment onto a new booking with one outbox event', async () => {
    prisma.payment = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'pay1',
        userId: 'u1',
        status: 'PAID',
        bookingId: null,
        reconciliationStatus: 'LATE_UNMATCHED',
        paidAt: new Date('2026-12-20T10:00:00Z'),
        originalBooking: { bookingRef: 'NE-OLD', status: 'FAILED' },
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    prisma.booking = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    bookings.create.mockResolvedValue({ id: 'b-new', bookingRef: 'NE-NEW' });

    const result = await service.rebookLatePayment('admin1', 'pay1', {
      propertyId: 'p1',
      guests: 2,
      checkIn: '2027-01-02',
      checkOut: '2027-01-04',
    } as any);

    expect(result).toMatchObject({ success: true, bookingRef: 'NE-NEW' });
    expect(bookings.create).toHaveBeenCalledWith(
      'admin1',
      expect.objectContaining({ idempotencyKey: 'rebook-pay1' }),
      { guestId: 'u1' },
    );
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'PAID' }) }),
    );
    expect(outbox.record).toHaveBeenCalledWith(
      prisma,
      'booking.status.Paid',
      'b-new',
      { bookingId: 'b-new' },
    );
  });

  it('releases the claim and rejects when the rebook dates have no inventory', async () => {
    prisma.payment = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'pay1',
        userId: 'u1',
        status: 'PAID',
        bookingId: null,
        reconciliationStatus: 'LATE_UNMATCHED',
        originalBooking: null,
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    bookings.create.mockRejectedValue(new ConflictException('no units'));

    await expect(
      service.rebookLatePayment('admin1', 'pay1', { propertyId: 'p1', guests: 1 } as any),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.payment.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'pay1', bookingId: null, reconciliationStatus: 'RECONCILING' },
      data: { reconciliationStatus: 'LATE_UNMATCHED' },
    });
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
