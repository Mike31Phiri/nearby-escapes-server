import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import axios from 'axios';
import { DpoService } from './dpo.service';
import { BOOKING_CONFIRM_PAID_JOB } from '../queues/queues.constants';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));
jest.mock('../notifications/notifications.service', () => ({ NotificationsService: class {} }));
jest.mock('../bookings/bookings.service', () => ({ BookingsService: class {} }));
jest.mock('../packages/packages.service', () => ({ PackagesService: class {} }));
jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

describe('DpoService', () => {
  let prisma: any;
  let queue: any;
  let bookingQueue: any;
  let packageQueue: any;
  let notificationQueue: any;
  let service: DpoService;
  const user = { id: 'u1', email: 'u@example.com', role: 'CUSTOMER' } as any;
  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn(), update: jest.fn() },
      packageBooking: { findUnique: jest.fn() }, payment: { findFirst: jest.fn() },
      packagePayment: { findFirst: jest.fn() },
    };
    queue = { add: jest.fn().mockResolvedValue({}) };
    bookingQueue = { add: jest.fn().mockResolvedValue({}) };
    packageQueue = { add: jest.fn().mockResolvedValue({}) };
    notificationQueue = { add: jest.fn().mockResolvedValue({}) };
    service = new DpoService(
      { get: jest.fn().mockReturnValue('') } as any,
      prisma,
      { expireHold: jest.fn() } as any,
      { expireHold: jest.fn() } as any,
      queue,
      bookingQueue,
      packageQueue,
      notificationQueue,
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

  it('queues a valid callback and rejects a missing transaction token', async () => {
    await expect(service.handleCallback({})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.handleCallback({ transToken: 't1', status: 'SUCCESSFUL' })).resolves.toBeUndefined();
    expect(queue.add).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ transToken: 't1' }), expect.objectContaining({ jobId: expect.stringContaining('t1'), attempts: 8 }));
  });

  it('ignores callbacks for unknown transactions and rejects malformed payloads', async () => {
    await expect(service.processCallback({})).rejects.toBeInstanceOf(BadRequestException);
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.packagePayment.findFirst.mockResolvedValue(null);
    await expect(service.processCallback({ transToken: 'unknown', status: 'FAILED' })).resolves.toBeUndefined();
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('writes only the payment row and queues one confirm job for a paid booking', async () => {
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', bookingId: 'b1' });
    prisma.$transaction = jest.fn(async (fn: any) => fn({
      payment: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'pay1', status: 'UNPAID' }),
        update: jest.fn().mockResolvedValue({}),
      },
    }));
    await service.processCallback({ transToken: 't1', status: 'SUCCESSFUL' });

    expect(bookingQueue.add).toHaveBeenCalledWith(
      BOOKING_CONFIRM_PAID_JOB,
      expect.objectContaining({ bookingId: 'b1', transToken: 't1' }),
      expect.objectContaining({ jobId: 'booking-confirm-paid-b1' }),
    );
    expect(notificationQueue.add).not.toHaveBeenCalled();
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });
});
