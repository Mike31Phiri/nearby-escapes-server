jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => () => undefined,
  WorkerHost: class {},
}));

import { ReceiptEventsProcessor } from './receipts.processor';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_GENERATION_JOB,
  SEND_RECEIPT_EMAIL_JOB,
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
  let emailQueue: any;
  let processor: ReceiptEventsProcessor;

  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn() },
      packageBooking: { findUnique: jest.fn() },
    };
    receipts = {
      buildBookingPayload: jest.fn().mockReturnValue({
        receiptNo: 'R1',
        guestEmail: 'ada@example.com',
        propertyName: 'Riverbend Lodge',
        bookingRef: 'NE-2026-00042',
      }),
      buildPackagePayload: jest.fn().mockReturnValue({ receiptNo: 'R2' }),
      generateReceipt: jest.fn().mockResolvedValue({
        receiptNo: 'R1',
        html: '<p>receipt</p>',
        filename: 'receipt.pdf',
        pdf: Buffer.from('pdf'),
      }),
      sendReceipt: jest.fn().mockResolvedValue(undefined),
    };
    emailQueue = { add: jest.fn().mockResolvedValue(undefined) };
    processor = new ReceiptEventsProcessor(prisma, receipts, emailQueue);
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
    expect(receipts.generateReceipt).toHaveBeenCalledTimes(1);
    expect(emailQueue.add).toHaveBeenCalledWith(
      SEND_RECEIPT_EMAIL_JOB,
      expect.objectContaining({
        bookingId: 'b1',
        to: 'ada@example.com',
        filename: 'receipt.pdf',
      }),
      expect.objectContaining({ jobId: 'send-receipt-email-b1' }),
    );
    expect(receipts.sendReceipt).not.toHaveBeenCalled();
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

    expect(emailQueue.add).not.toHaveBeenCalled();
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
