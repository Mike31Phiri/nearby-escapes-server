jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));

import { BookingsService } from './bookings.service';
import { PrismaService } from '../prisma/prisma.service';

describe('BookingsService - 2-Step Check-In Handshake', () => {
  let service: BookingsService;
  let prisma: any;
  let notifications: any;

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
    notifications = {
      sendBookingStatusUpdate: jest.fn(),
    };
    service = new BookingsService(
      prisma as PrismaService,
      notifications as any,
      { add: jest.fn() } as any,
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

    const result = await service.checkIn('b_123', 'host_1', {
      invoiceNumber: 'INV-001',
      payoutMethod: 'MOBILE_MONEY',
      payoutDestination: { phoneNumber: '+260971234567' },
    });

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
          actionUrl: '/bookings/b_123/confirm-check-in',
        }),
      }),
    );
  });
});
