import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import axios from 'axios';
import { DpoService } from './dpo.service';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));
jest.mock('../notifications/notifications.service', () => ({ NotificationsService: class {} }));
jest.mock('../bookings/bookings.service', () => ({ BookingsService: class {} }));
jest.mock('../packages/packages.service', () => ({ PackagesService: class {} }));
jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

describe('DpoService', () => {
  let prisma: any;
  let packages: any;
  let service: DpoService;
  let tx: any;
  const user = { id: 'u1', email: 'u@example.com', role: 'CUSTOMER' } as any;

  beforeEach(() => {
    tx = {
      booking: { update: jest.fn().mockResolvedValue({}) },
      payment: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      packagePayment: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    prisma = {
      booking: { findUnique: jest.fn(), update: jest.fn() },
      packageBooking: { findUnique: jest.fn() },
      payment: { findFirst: jest.fn() },
      packagePayment: { findFirst: jest.fn() },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    packages = { expireHold: jest.fn(), confirmPaid: jest.fn() };
    service = new DpoService(
      { get: jest.fn().mockReturnValue('') } as any,
      prisma,
      { expireHold: jest.fn() } as any,
      packages,
    );
    jest.clearAllMocks();
  });

  it('requires an existing booking and the owner or an admin to create a payment token', async () => {
    await expect(service.createPaymentToken(user, { bookingRef: 'missing', customer: { name: 'Ada', phone: '' } } as any)).rejects.toBeInstanceOf(NotFoundException);
    prisma.booking.findUnique.mockResolvedValue({ id: 'b1', guestId: 'u2', status: 'PENDING', paymentStatus: 'UNPAID', expiresAt: new Date(Date.now() + 60_000), amount: 1000, currency: 'ZMW' });
    prisma.packageBooking.findUnique.mockResolvedValue(null);
    await expect(service.createPaymentToken(user, { bookingRef: 'b1', customer: { name: 'Ada', phone: '' } } as any)).rejects.toThrow('Only the booking guest');
  });

  it('saves the token on the existing payment row in one transaction and never resets a paid payment', async () => {
    prisma.booking.findUnique.mockResolvedValue({ id: 'b1', guestId: 'u1', status: 'PENDING', paymentStatus: 'UNPAID', expiresAt: new Date(Date.now() + 60_000), amount: 1000, currency: 'ZMW' });
    (axios.post as jest.Mock).mockResolvedValue({ data: { transToken: 'tok1' } });
    tx.payment.findUnique.mockResolvedValue({ id: 'pay1', status: 'UNPAID' });

    const result = await service.createPaymentToken(user, { bookingRef: 'NE-1', customer: { name: 'Ada Banda', phone: '0977' } } as any);

    expect(result).toMatchObject({ success: true, transToken: 'tok1' });
    expect(tx.booking.update).toHaveBeenCalledWith({ where: { bookingRef: 'NE-1' }, data: { transToken: 'tok1' } });
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'pay1' },
      data: expect.objectContaining({ providerRef: 'tok1', provider: 'DPO', status: 'UNPAID' }),
    }));

    tx.payment.update.mockClear();
    tx.payment.findUnique.mockResolvedValue({ id: 'pay1', status: 'PAID' });
    await service.createPaymentToken(user, { bookingRef: 'NE-1', customer: { name: 'Ada Banda', phone: '0977' } } as any);
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('requires an existing transaction and an authorized caller to verify the token', async () => {
    await expect(service.verifyToken('missing', user)).rejects.toBeInstanceOf(NotFoundException);
    prisma.payment.findFirst.mockResolvedValue({ booking: { guestId: 'u2', bookingRef: 'R1' } });
    await expect(service.verifyToken('t1', user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns the gateway verification result without settling it', async () => {
    prisma.payment.findFirst.mockResolvedValue({ booking: { guestId: 'u1', bookingRef: 'R1' } });
    (axios.post as jest.Mock).mockResolvedValue({ data: { result: '000', transactionStatus: 'SUCCESSFUL' } });

    const check = await service.verifyToken('t1', user);

    expect(check).toMatchObject({ completed: true, transToken: 't1', bookingRef: 'R1' });
  });

  it('marks a failed gateway verify as not completed', async () => {
    prisma.payment.findFirst.mockResolvedValue({ booking: { guestId: 'u1', bookingRef: 'R1' } });
    (axios.post as jest.Mock).mockResolvedValue({ data: { result: '900' } });

    const check = await service.verifyToken('t1', user);

    expect(check.completed).toBe(false);
  });

  it('turns a DPO verify error into a bad request', async () => {
    prisma.payment.findFirst.mockResolvedValue({ booking: { guestId: 'u1', bookingRef: 'R1' } });
    (axios.post as jest.Mock).mockRejectedValue(new Error('down'));
    await expect(service.verifyToken('t1', user)).rejects.toBeInstanceOf(BadRequestException);
  });
});
