jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));

import { BookingsService } from './bookings.service';
import { PrismaService } from '../prisma/prisma.service';
import { BOOKING_CHECKED_IN_NOTIFICATION_JOB } from '../queues/queues.constants';

describe('BookingsService - Check-In', () => {
  let service: BookingsService;
  let prisma: any;
  let notificationQueue: any;
  let receiptQueue: any;

  beforeEach(() => {
    prisma = {
      booking: {
        findFirst: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
      notification: {
        create: jest.fn().mockRejectedValue(new Error('Notification storage unavailable')),
      },
      invoice: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payout: {
        upsert: jest.fn().mockResolvedValue({ id: 'payout_1', status: 'PENDING' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma.$transaction = jest.fn((callback: any) =>
      callback({
        booking: {
          update: prisma.booking.update,
          findUniqueOrThrow: prisma.booking.findUniqueOrThrow,
        },
        invoice: { updateMany: prisma.invoice.updateMany },
        payout: {
          upsert: prisma.payout.upsert,
          updateMany: prisma.payout.updateMany,
        },
        stayBooking: { updateMany: jest.fn() },
        stayInventory: { updateMany: jest.fn() },
      }),
    );
    notificationQueue = { add: jest.fn().mockResolvedValue(undefined) };
    receiptQueue = { add: jest.fn().mockResolvedValue(undefined) };
    service = new BookingsService(
      prisma as PrismaService,
      notificationQueue as any,
      receiptQueue as any,
    );
  });

  const mockBooking = {
    id: 'b_123',
    bookingRef: 'NE-2026-0001',
    propertyId: 'prop_1',
    guestId: 'guest_1',
    hostId: 'host_1',
    amount: 100000, // ZMW 1,000.00 in ngwee
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    property: { name: 'Zambezi River Sun Lodge', hostId: 'host_1' },
    host: { id: 'host_1' },
    checkedInAt: null,
    stayBooking: null,
    experienceBooking: null,
    transportBooking: null,
    invoice: {
      id: 'invoice_1',
      status: 'GENERATED',
      invoiceNumber: 'INV-001',
      providerId: 'zoho_001',
      verifiedAt: null,
      verifiedByHostId: null,
    },
    payout: null,
  };

  it('Step 1: Host initiates check-in, creates notification for guest and returns pending', async () => {
    prisma.booking.findFirst.mockResolvedValue(mockBooking);
    prisma.user.findUnique.mockResolvedValue({ id: 'host_1', role: 'HOST' });

    const result = await service.checkIn('b_123', 'host_1');

    expect(result.status).toBe('CHECKED_IN');
    expect(result.message).toContain('Check-in completed');
    expect(prisma.booking.update).toHaveBeenCalledWith({
      where: { id: 'b_123' },
      data: { status: 'CHECKED_IN' },
    });
<<<<<<< HEAD

    expect(result.checkInPending).toBe(true);
    expect(result.message).toContain('Waiting for guest confirmation');
    expect(prisma.payout.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          method: 'MOBILE_MONEY',
          destinationDetails: { phoneNumber: '+260971234567' },
          status: 'PENDING',
        }),
      }),
    );
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'guest_1',
          type: 'CHECKED_IN',
        }),
      }),
    );
  });

=======
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_CHECKED_IN_NOTIFICATION_JOB,
      { bookingId: 'b_123' },
      expect.objectContaining({ jobId: 'booking-checked-in-b_123' }),
    );
  });
>>>>>>> 301cb435aec5cb80879f7dcec7170c526483ef7f
});
