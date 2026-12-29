import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import axios from 'axios';
import { DpoService } from './dpo.service';
import {
  BOOKING_PAID_EVENT,
  PAYMENT_FAILED_EVENT,
  PAYMENT_LATE_EVENT,
} from '../outbox/outbox.service';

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
      payment: { findUniqueOrThrow: jest.fn(), update: jest.fn().mockResolvedValue({}) },
      booking: { updateMany: jest.fn(), findUnique: jest.fn() },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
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

  it('requires an existing transaction and an authorized caller to verify payment', async () => {
    await expect(service.verifyPayment('missing', user)).rejects.toBeInstanceOf(NotFoundException);
    prisma.payment.findFirst.mockResolvedValue({ booking: { guestId: 'u2', bookingRef: 'R1' } });
    await expect(service.verifyPayment('t1', user)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('processes a valid callback directly and rejects a missing transaction token', async () => {
    await expect(service.handleCallback({})).rejects.toBeInstanceOf(BadRequestException);
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.packagePayment.findFirst.mockResolvedValue(null);
    await expect(service.handleCallback({ transToken: 't1', status: 'SUCCESSFUL' })).resolves.toBeUndefined();
    expect(prisma.payment.findFirst).toHaveBeenCalledWith({ where: { providerRef: 't1' } });
  });

  it('ignores callbacks for unknown transactions and rejects malformed payloads', async () => {
    await expect(service.processCallback({})).rejects.toBeInstanceOf(BadRequestException);
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.packagePayment.findFirst.mockResolvedValue(null);
    await expect(service.processCallback({ transToken: 'unknown', status: 'FAILED' })).resolves.toBeUndefined();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('writes the payment, confirms the booking and records one outbox event in one transaction', async () => {
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
    tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });
    tx.booking.updateMany.mockResolvedValue({ count: 1 });
    await service.processCallback({ transToken: 't1', status: 'SUCCESSFUL' });

    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PAID' }) }));
    expect(tx.booking.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING' }),
      data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'PAID' }),
    }));
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: BOOKING_PAID_EVENT,
        aggregateId: 'b1',
      }),
    });
  });

  it('records one outbox event for a failed payment and no job', async () => {
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
    tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });
    await service.processCallback({ transToken: 't1', status: 'FAILED' });

    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }));
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: PAYMENT_FAILED_EVENT,
        aggregateId: 'b1',
      }),
    });
  });

  it('marks a payment late and unattached when the hold already closed', async () => {
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
    tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'UNPAID', bookingId: 'b1' });
    tx.booking.updateMany.mockResolvedValue({ count: 0 });
    tx.booking.findUnique.mockResolvedValue({ status: 'EXPIRED', paymentStatus: 'UNPAID' });
    await service.processCallback({ transToken: 't1', status: 'SUCCESSFUL' });

    expect(tx.payment.update).toHaveBeenCalledWith({
      where: { id: 'pay1' },
      data: expect.objectContaining({
        bookingId: null,
        originalBookingId: 'b1',
        reconciliationStatus: 'LATE_UNMATCHED',
      }),
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: PAYMENT_LATE_EVENT,
        aggregateId: 'b1',
      }),
    });
  });

  it('ignores a duplicate successful callback for a paid payment', async () => {
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
    tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'pay1', status: 'PAID', bookingId: 'b1' });
    await service.processCallback({ transToken: 't1', status: 'SUCCESSFUL' });

    expect(tx.booking.updateMany).not.toHaveBeenCalled();
    expect(tx.outboxEvent.create).not.toHaveBeenCalled();
  });
});
