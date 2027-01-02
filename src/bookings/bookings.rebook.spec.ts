import { ConflictException } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { BOOKING_PAID_EVENT } from '../outbox/outbox.events';

describe('BookingsService late payment rebook', () => {
  let prisma: any;
  let tx: any;
  let service: BookingsService;

  const booking = {
    id: 'b1',
    bookingRef: 'NE-1',
    guestId: 'u1',
    hostId: 'h1',
    status: 'FAILED',
    paymentStatus: 'UNPAID',
    property: { title: 'Riverbend Lodge' },
    stayBooking: null,
    experienceBooking: null,
    transportBooking: {
      transportId: 't1',
      transportInventoryId: 'inv1',
      seats: 2,
      date: new Date('2027-02-01T00:00:00.000Z'),
    },
  };
  const latePayment = {
    id: 'pay1',
    status: 'PAID',
    bookingId: null,
    originalBookingId: 'b1',
    reconciliationStatus: 'LATE_UNMATCHED',
  };

  beforeEach(() => {
    tx = {
      transportInventory: {
        findUnique: jest.fn().mockResolvedValue({ id: 'inv1', availableSeats: 5 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      booking: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      notification: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      booking: { findFirst: jest.fn().mockResolvedValue(booking) },
      payment: {
        findUnique: jest.fn().mockResolvedValue(latePayment),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    service = new BookingsService(prisma);
  });

  it('takes inventory, confirms the booking, ties the payment and writes guest, host and outbox rows', async () => {
    await expect(
      service.rebookExistingBooking('b1', 'pay1', 'admin-1'),
    ).resolves.toMatchObject({
      success: true,
      bookingId: 'b1',
      paymentId: 'pay1',
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
    });

    expect(tx.transportInventory.updateMany).toHaveBeenCalledWith({
      where: { id: 'inv1', availableSeats: { gte: 2 } },
      data: { availableSeats: { decrement: 2 } },
    });
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'FAILED', paymentStatus: 'UNPAID' },
      data: {
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        expiresAt: null,
        refundAmount: 0,
      },
    });
    expect(tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'pay1', reconciliationStatus: 'RECONCILING' }),
        data: expect.objectContaining({
          bookingId: 'b1',
          reconciliationStatus: 'RECONCILED',
          reconciledBy: 'admin-1',
        }),
      }),
    );
    expect(tx.notification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ userId: 'u1', type: 'BOOKING_CONFIRMED' }),
        expect.objectContaining({ userId: 'h1', type: 'BOOKING_CONFIRMED' }),
      ],
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: BOOKING_PAID_EVENT,
        aggregateId: 'b1',
        payload: expect.objectContaining({ bookingId: 'b1', paymentId: 'pay1' }),
      }),
    });
  });

  it('releases the payment claim when inventory is gone', async () => {
    tx.transportInventory.findUnique.mockResolvedValue({ id: 'inv1', availableSeats: 0 });

    await expect(
      service.rebookExistingBooking('b1', 'pay1', 'admin-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.booking.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.createMany).not.toHaveBeenCalled();
    expect(prisma.payment.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'pay1', bookingId: null, reconciliationStatus: 'RECONCILING' },
      data: { reconciliationStatus: 'LATE_UNMATCHED' },
    });
  });
});
