jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => () => undefined,
  WorkerHost: class {},
}));

import { ReceiptEventsProcessor } from './receipts.processor';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_GENERATION_JOB,
  RECEIPT_READY_NOTIFICATION_JOB,
  PACKAGE_RECEIPT_READY_JOB,
} from '../queues/queues.constants';


function paidBooking() {
  return {
    id: 'b1',
    bookingRef: 'NE-2026-00042',
    amount: 450000,
    paymentStatus: 'PAID',
    guest: { name: 'Ada Banda', email: 'ada@example.com' },
    property: { name: 'Riverbend Lodge' },
    payment: { amount: 450000, method: 'MOBILE_MONEY', providerRef: 'TXN-1' },
    stayBooking: {
      checkIn: new Date('2026-12-28T10:00:00.000Z'),
      checkOut: new Date('2026-12-31T10:00:00.000Z'),
      guests: 2,
    },
    experienceBooking: null,
    transportBooking: null,
  };
}

describe('ReceiptEventsProcessor', () => {
  let prisma: any;
  let receipts: any;
  let notificationQueue: any;
  let processor: ReceiptEventsProcessor;

  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn() },
      packageBooking: { findUnique: jest.fn() },
    };
    receipts = {
      buildBookingPayload: jest.fn().mockReturnValue({ receiptNo: 'R1' }),
      buildPackagePayload: jest.fn().mockReturnValue({ receiptNo: 'R2' }),
      sendReceipt: jest.fn().mockResolvedValue(undefined),
    };
    notificationQueue = { add: jest.fn().mockResolvedValue(undefined) };
    processor = new ReceiptEventsProcessor(prisma, receipts, notificationQueue);
  });

  it('generates and sends a receipt for a paid booking', async () => {
    prisma.booking.findUnique.mockResolvedValue(paidBooking());

    await processor.process({
      name: RECEIPT_GENERATION_JOB,
      data: { bookingId: 'b1' },
    } as any);

    expect(prisma.booking.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'b1' } }),
    );
    expect(receipts.buildBookingPayload).toHaveBeenCalledTimes(1);
    expect(receipts.sendReceipt).toHaveBeenCalledWith({ receiptNo: 'R1' });
    expect(notificationQueue.add).toHaveBeenCalledWith(
      RECEIPT_READY_NOTIFICATION_JOB,
      { bookingId: 'b1' },
      expect.objectContaining({ jobId: 'receipt-ready-notification-b1' }),
    );
  });

  it('skips a booking that is not paid', async () => {
    prisma.booking.findUnique.mockResolvedValue({
      ...paidBooking(),
      paymentStatus: 'PENDING',
    });

    await processor.process({
      name: RECEIPT_GENERATION_JOB,
      data: { bookingId: 'b1' },
    } as any);

    expect(receipts.sendReceipt).not.toHaveBeenCalled();
    expect(notificationQueue.add).not.toHaveBeenCalled();
  });

  it('skips a booking that does not exist', async () => {
    prisma.booking.findUnique.mockResolvedValue(null);

    await processor.process({
      name: RECEIPT_GENERATION_JOB,
      data: { bookingId: 'missing' },
    } as any);

    expect(receipts.buildBookingPayload).not.toHaveBeenCalled();
    expect(receipts.sendReceipt).not.toHaveBeenCalled();
  });

  it('generates and sends a receipt for a paid package booking', async () => {
    prisma.packageBooking.findUnique.mockResolvedValue({
      id: 'p1',
      paymentStatus: 'PAID',
    });

    await processor.process({
      name: PACKAGE_RECEIPT_GENERATION_JOB,
      data: { packageBookingId: 'p1' },
    } as any);

    expect(receipts.buildPackagePayload).toHaveBeenCalledTimes(1);
    expect(receipts.sendReceipt).toHaveBeenCalledWith({ receiptNo: 'R2' });
    expect(notificationQueue.add).toHaveBeenCalledWith(
      PACKAGE_RECEIPT_READY_JOB,
      { packageBookingId: 'p1' },
      expect.objectContaining({ jobId: 'package-receipt-ready-p1' }),
    );
  });

  it('ignores other job names', async () => {
    await processor.process({
      name: 'some-other-job',
      data: { bookingId: 'b1' },
    } as any);

    expect(prisma.booking.findUnique).not.toHaveBeenCalled();
    expect(prisma.packageBooking.findUnique).not.toHaveBeenCalled();
  });
});
