jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { BookingsService } from './bookings.service';
import {
  BOOKING_CANCELLED_NOTIFICATION_JOB,
  BOOKING_CONFIRMED_NOTIFICATION_JOB,
  BOOKING_CREATED_NOTIFICATION_JOB,
  BOOKING_HOLD_EXPIRED_JOB,
  BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
  PAYMENT_LATE_JOB,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

describe('BookingsService', () => {
  let prisma: any;
  let bookingQueue: any;
  let notificationQueue: any;
  let receiptQueue: any;
  let service: BookingsService;
  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn(), updateMany: jest.fn() },
      packageBooking: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findUnique: jest.fn(), create: jest.fn() },
      property: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      stay: { findMany: jest.fn(), update: jest.fn() },
      stayDateBlock: { findMany: jest.fn().mockResolvedValue([]) },
      stayInventory: { findMany: jest.fn().mockResolvedValue([{ id: 'inv1', total: 2, available: 2 }]), aggregate: jest.fn(), updateMany: jest.fn() },
      stayBooking: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), count: jest.fn().mockResolvedValue(0), aggregate: jest.fn().mockResolvedValue({ _sum: { units: 0 } }) },
      transport: { findMany: jest.fn(), update: jest.fn() },
      transportInventory: { findMany: jest.fn().mockResolvedValue([{ id: 'transInv1', available: 5 }]), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      transportBooking: { create: jest.fn(), findUnique: jest.fn() },
      experienceSlot: { findMany: jest.fn().mockResolvedValue([{ id: 'slot1', startTime: '10:00', maxCapacity: 4, available: 4 }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      experienceBooking: { create: jest.fn(), aggregate: jest.fn().mockResolvedValue({ _sum: { guests: 0 } }) },
      notification: { create: jest.fn().mockResolvedValue({ id: 'n1' }) },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'inv1' }]),
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    bookingQueue = {
      add: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    notificationQueue = { add: jest.fn().mockResolvedValue(undefined) };
    receiptQueue = { add: jest.fn().mockResolvedValue(undefined) };
    service = new BookingsService(
      prisma,
      bookingQueue as any,
      notificationQueue as any,
      receiptQueue as any,
    );
  });

  it('requires a property identifier when creating a booking', async () => {
    await expect(service.create(undefined, {} as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a date-based stay booking and schedules its pending hold', async () => {
    const host = { id: 'h1', name: 'Host', email: 'host@example.com' };
    prisma.property.findUnique.mockResolvedValue({
      id: 'p1', hostId: 'h1', type: 'STAY', status: 'ACTIVE', name: 'Cabin', currency: 'ZMW', draftData: {},
      host, stays: [{ id: 's1', rate: 10000 }], experiences: [], transports: [],
    });
    prisma.stayDateBlock.findMany.mockResolvedValue([{ checkOutAt: new Date('2026-12-01T00:00:00Z') }]);
    notificationQueue.add.mockRejectedValue(new Error('queue unavailable'));
    prisma.user.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id || 'guest1', role: 'CUSTOMER', email: 'guest@example.com', name: 'Guest', phone: '0970000000' }));
    prisma.$queryRaw.mockResolvedValue([{ id: 'inv1' }]);
    prisma.booking.count = jest.fn().mockResolvedValue(0);
    prisma.booking.create = jest.fn().mockResolvedValue({ id: 'b1' });
    prisma.booking.findUniqueOrThrow.mockResolvedValue({ id: 'b1', bookingRef: 'NE-2026-0001', guestId: 'guest1', hostId: 'h1', status: 'PENDING', amount: 20000, currency: 'ZMW', expiresAt: new Date(Date.now() + 600000), property: { id: 'p1', name: 'Cabin', type: 'STAY', location: 'Town' }, createdAt: new Date() });
    const result = await service.create('guest1', { propertyId: 'p1', stayId: 's1', guests: 2, checkIn: '2027-01-02', checkOut: '2027-01-04' } as any);
    expect(result).toMatchObject({ id: 'b1', status: 'pending', bookingRef: 'NE-2026-0001' });
    expect(prisma.stayBooking.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ stayId: 's1', guests: 2 }) }));
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_CREATED_NOTIFICATION_JOB,
      { bookingId: 'b1' },
      expect.objectContaining({ jobId: 'booking-created-notification-b1' }),
    );
  });

  it('creates experience and transport bookings through their capacity checks', async () => {
    prisma.user.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id || 'guest1', role: 'CUSTOMER', email: 'guest@example.com', name: 'Guest', phone: '0970000000' }));
    prisma.booking.count = jest.fn().mockResolvedValue(1);
    prisma.booking.create = jest.fn().mockResolvedValue({ id: 'b2' });
    prisma.booking.findUniqueOrThrow.mockImplementation(async ({ where }: any) => ({ id: where.id, bookingRef: 'NE-2026-0002', guestId: 'guest1', hostId: 'h1', status: 'PENDING', amount: 20000, currency: 'ZMW', expiresAt: new Date(Date.now() + 600000), property: { id: 'p2', name: 'Activity', type: 'EXPERIENCE', location: 'Town' }, createdAt: new Date() }));

    prisma.property.findUnique.mockResolvedValue({ id: 'p2', hostId: 'h1', type: 'EXPERIENCE', status: 'ACTIVE', name: 'Activity', currency: 'ZMW', host: { id: 'h1', name: 'Host', email: 'host@example.com' }, experiences: [{ id: 'e1', rate: 10000, priceTiers: [{ minGuests: 2, rate: 9000 }, { minGuests: 4, rate: 8000 }] }], stays: [], transports: [] });
    await service.create('guest1', { propertyId: 'p2', experienceId: 'e1', guests: 2, date: '2027-02-01', experienceSlotId: 'slot1' } as any);
    expect(prisma.experienceBooking.create).toHaveBeenCalled();

    prisma.property.findUnique.mockResolvedValue({ id: 'p3', hostId: 'h1', type: 'TRANSPORT', status: 'ACTIVE', name: 'Transfer', currency: 'ZMW', host: { id: 'h1', name: 'Host', email: 'host@example.com' }, transports: [{ id: 't1', rate: 10000 }], stays: [], experiences: [] });
    prisma.booking.create = jest.fn().mockResolvedValue({ id: 'b3' });
    prisma.booking.findUniqueOrThrow.mockResolvedValue({ id: 'b3', bookingRef: 'NE-2026-0003', guestId: 'guest1', hostId: 'h1', status: 'PENDING', amount: 10000, currency: 'ZMW', expiresAt: new Date(Date.now() + 600000), property: { id: 'p3', name: 'Transfer', type: 'TRANSPORT', location: 'Town' }, createdAt: new Date() });
    await service.create('guest1', { propertyId: 'p3', transportId: 't1', guests: 1, date: '2027-02-01' } as any);
    expect(prisma.transportBooking.create).toHaveBeenCalled();
  });

  it('releases holds only for the owning guest and supports missing booking reads', async () => {
    prisma.booking.findUnique.mockResolvedValue(null);
    await expect(service.releaseHold('b1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    prisma.booking.findUnique.mockResolvedValue({ id: 'b1', guestId: 'u2', status: 'PENDING' });
    await expect(service.releaseHold('b1', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(service.findOne('b1', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getReceipt('b1', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.cancel('b1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.checkOut('b1', 'h1')).rejects.toBeInstanceOf(NotFoundException);
    prisma.booking.findUnique.mockResolvedValue(null);
    await expect(service.updateStatus('b1', 'h1', 'CONFIRMED' as any)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('cancels an owned booking, releases a pending hold, and updates booking status', async () => {
    const base = { id: 'b1', bookingRef: 'R1', propertyId: 'p1', guestId: 'u1', hostId: 'h1', amount: 5000, currency: 'ZMW', status: 'PENDING', paymentStatus: 'UNPAID', property: { id: 'p1', name: 'Cabin', location: 'Town', hostId: 'h1' }, createdAt: new Date() };
    prisma.property.findUnique.mockResolvedValue(null);
    prisma.booking.findFirst.mockResolvedValue(base);
    prisma.booking.update.mockResolvedValue({ ...base, status: 'CANCELLED', property: base.property });
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'guest@example.com', name: 'Guest', role: 'CUSTOMER' });
    await expect(service.cancel('R1', 'u1', 'change of plans')).resolves.toMatchObject({ status: 'cancelled', cancelledBy: 'guest', refundEligible: true, refundAmount: 2500 });
    expect(prisma.booking.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ specialRequests: 'Cancelled by guest: change of plans' }) }));
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_CANCELLED_NOTIFICATION_JOB,
      { bookingId: 'b1', cancelledBy: 'guest' },
      expect.objectContaining({ jobId: 'booking-cancelled-notification-b1' }),
    );

    prisma.booking.findUnique.mockResolvedValue({ ...base, status: 'PENDING' });
    await expect(service.releaseHold('b1', 'u1')).resolves.toMatchObject({ success: true });

    prisma.booking.findUnique.mockResolvedValue({ ...base, property: { ...base.property, hostId: 'h1' } });
    prisma.booking.update.mockResolvedValue({ ...base, status: 'CONFIRMED', property: base.property });
    await expect(service.updateStatus('b1', 'h1', 'CONFIRMED' as any)).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('lets the host cancel with a full refund and a penalty inside 48 hours', async () => {
    const checkIn = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const base = { id: 'b2', bookingRef: 'R2', propertyId: 'p1', guestId: 'u1', hostId: 'h1', amount: 5000, currency: 'ZMW', status: 'CONFIRMED', paymentStatus: 'PAID', property: { id: 'p1', name: 'Cabin', location: 'Town', hostId: 'h1' }, stayBooking: { bookingId: 'b2', stayInventoryId: 'i1', checkIn, units: 1 }, createdAt: new Date() };
    prisma.property.findUnique.mockResolvedValue(null);
    prisma.booking.findFirst.mockResolvedValue(base);
    prisma.user.findUnique.mockResolvedValue({ id: 'h1', role: 'HOST', name: 'Host' });
    prisma.stayBooking.findUnique.mockResolvedValue(null);
    prisma.booking.update.mockResolvedValue({ ...base, status: 'CANCELLED' });
    prisma.notification.create.mockRejectedValue(new Error('notification unavailable'));
    await expect(service.cancel('R2', 'h1', 'maintenance')).resolves.toMatchObject({ status: 'cancelled', cancelledBy: 'host', inventoryReopened: true, refundAmountNgwee: 5000, penaltyFeeNgwee: 500 });
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_CANCELLED_NOTIFICATION_JOB,
      { bookingId: 'b2', cancelledBy: 'host' },
      expect.objectContaining({ jobId: 'booking-cancelled-notification-b2' }),
    );

    prisma.booking.findFirst.mockResolvedValue({ ...base, status: 'CHECKED_IN', stayBooking: { ...base.stayBooking, checkedInAt: new Date() } });
    prisma.booking.update.mockResolvedValue({ ...base, status: 'COMPLETED' });
    prisma.stayBooking.findUnique.mockResolvedValue(null);
    await expect(service.checkOut('R2', 'h1')).resolves.toMatchObject({ message: expect.stringContaining('Check-out completed successfully') });
  });

  it('lets an admin cancel with a full refund and no penalty, and blocks other users', async () => {
    const base = { id: 'b1', bookingRef: 'R1', propertyId: 'p1', guestId: 'u1', hostId: 'h1', amount: 5000, currency: 'ZMW', status: 'CONFIRMED', paymentStatus: 'PAID', property: { id: 'p1', name: 'Cabin', location: 'Town', hostId: 'h1' }, createdAt: new Date() };
    prisma.booking.findFirst.mockResolvedValue(base);
    prisma.booking.update.mockResolvedValue({ ...base, status: 'CANCELLED' });
    prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === 'admin1') return { id: 'admin1', role: 'ADMIN', name: 'Admin' };
      if (where.id === 'u1') return { id: 'u1', email: 'guest@example.com', name: 'Guest', role: 'CUSTOMER' };
      return { id: 'h1', email: 'host@example.com', name: 'Host', role: 'HOST' };
    });
    await expect(service.cancel('R1', 'admin1')).resolves.toMatchObject({ status: 'cancelled', cancelledBy: 'admin', refundAmountNgwee: 5000, penaltyFeeNgwee: 0 });
    expect(prisma.booking.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ paymentStatus: 'REFUNDED', refundAmount: 5000 }) }));

    prisma.user.findUnique.mockResolvedValue({ id: 'u9', role: 'CUSTOMER' });
    await expect(service.cancel('R1', 'u9')).rejects.toBeInstanceOf(ForbiddenException);

    prisma.booking.findFirst.mockResolvedValue({ ...base, status: 'COMPLETED' });
    await expect(service.cancel('R1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    prisma.booking.findFirst.mockResolvedValue({ ...base, status: 'CANCELLED' });
    await expect(service.cancel('R1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reads empty booking lists and filters guest list requests', async () => {
    prisma.booking.findMany.mockResolvedValue([]);
    await expect(service.getGuestBookingsGrouped('u1')).resolves.toMatchObject({ stats: { totalBookingsCount: 0 } });
    await expect(service.getGuestBookings('u1', { category: 'upcoming', page: 0, limit: 1 } as any)).resolves.toEqual([]);
    await expect(service.findMyBookings('u1')).resolves.toEqual([]);
  });

  it('confirms a paid booking and queues one notification and one receipt', async () => {
    prisma.booking.findUnique.mockResolvedValue({
      bookingRef: 'NE-2026-0001', guestId: 'g1', hostId: 'h1', status: 'PENDING', paymentStatus: 'UNPAID',
    });
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    await service.confirmPaid('b1', new Date());
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING' }),
      data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null }),
    }));
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_CONFIRMED_NOTIFICATION_JOB,
      { bookingId: 'b1', bookingRef: 'NE-2026-0001', guestId: 'g1', hostId: 'h1' },
      expect.objectContaining({ jobId: 'booking-confirmed-notification-b1' }),
    );
    expect(receiptQueue.add).toHaveBeenCalledWith(
      RECEIPT_GENERATION_JOB,
      { bookingId: 'b1' },
      expect.objectContaining({ jobId: 'receipt-b1' }),
    );
  });

  it('queues a late payment notice when the hold already closed', async () => {
    prisma.booking.findUnique.mockResolvedValue({
      bookingRef: 'NE-2026-0001', guestId: 'g1', hostId: 'h1', status: 'EXPIRED', paymentStatus: 'UNPAID',
    });
    prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    receiptQueue.add.mockClear();
    await service.confirmPaid('b1', new Date());
    expect(notificationQueue.add).toHaveBeenCalledWith(
      PAYMENT_LATE_JOB,
      { bookingId: 'b1' },
      expect.objectContaining({ jobId: 'late-payment-b1' }),
    );
    expect(receiptQueue.add).not.toHaveBeenCalled();
  });

  it('safely expires absent holds', async () => {
    prisma.booking.findMany.mockResolvedValue([]);
    await expect(service.handleExpiredHolds()).resolves.toBeUndefined();
    prisma.booking.findUnique.mockResolvedValue(null);
    await expect(service.expireHold('missing')).resolves.toBe(false);
  });

  it('claims expired holds atomically and processes scheduled expiration batches', async () => {
    const expired = { id: 'b-expired', bookingRef: 'R-EXPIRED', propertyId: 'p1', status: 'PENDING', expiresAt: new Date(Date.now() - 60_000) };
    prisma.booking.findUnique.mockResolvedValue(expired);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.property.findUnique.mockResolvedValue(null);
    await expect(service.expireHold('b-expired')).resolves.toBe(true);
    prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.expireHold('b-expired')).resolves.toBe(false);

    prisma.booking.findMany.mockResolvedValue([expired]);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.handleExpiredHolds()).resolves.toBeUndefined();
  });

  it('checks missing booking during host check-in', async () => {
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(service.checkIn('b1', 'h1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns the first booking for a repeated idempotency key', async () => {
    const host = { id: 'h1', name: 'Host', email: 'host@example.com' };
    prisma.property.findUnique.mockResolvedValue({
      id: 'p1', hostId: 'h1', type: 'STAY', status: 'ACTIVE', name: 'Cabin', currency: 'ZMW', draftData: {},
      host, stays: [{ id: 's1', rate: 10000 }], experiences: [], transports: [],
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'guest1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    const existing = { id: 'b1', bookingRef: 'NE-2026-0001', propertyId: 'p1', guestId: 'guest1', hostId: 'h1', status: 'PENDING', amount: 20000, currency: 'ZMW', expiresAt: new Date(Date.now() + 600000), property: { id: 'p1', name: 'Cabin', type: 'STAY' }, createdAt: new Date(), guest: {}, stayBooking: null, experienceBooking: null, transportBooking: null, payment: null };
    prisma.booking.findFirst.mockResolvedValue(existing);
    prisma.booking.create = jest.fn();

    const result = await service.create('guest1', {
      propertyId: 'p1', stayId: 's1', guests: 1,
      checkIn: '2027-01-02', checkOut: '2027-01-04',
      idempotencyKey: 'checkout-abc',
    } as any);

    expect(result).toMatchObject({ id: 'b1', bookingRef: 'NE-2026-0001' });
    expect(prisma.booking.create).not.toHaveBeenCalled();
    expect(prisma.stayInventory.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an idempotency key that belongs to another listing', async () => {
    prisma.property.findUnique.mockResolvedValue({
      id: 'p1', hostId: 'h1', type: 'STAY', status: 'ACTIVE', name: 'Cabin', currency: 'ZMW', draftData: {},
      host: { id: 'h1', name: 'Host' }, stays: [{ id: 's1', rate: 10000 }], experiences: [], transports: [],
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'guest1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    prisma.booking.findFirst.mockResolvedValue({ id: 'b1', propertyId: 'p2' });
    await expect(
      service.create('guest1', {
        propertyId: 'p1', stayId: 's1', guests: 1,
        checkIn: '2027-01-02', checkOut: '2027-01-04',
        idempotencyKey: 'checkout-abc',
      } as any),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('adds the delayed hold job after a pending booking', async () => {
    prisma.property.findUnique.mockResolvedValue({
      id: 'p1', hostId: 'h1', type: 'STAY', status: 'ACTIVE', name: 'Cabin', currency: 'ZMW', draftData: {},
      host: { id: 'h1', name: 'Host' }, stays: [{ id: 's1', rate: 10000 }], experiences: [], transports: [],
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'guest1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    prisma.booking.findFirst.mockResolvedValue(null);
    prisma.booking.count = jest.fn().mockResolvedValue(0);
    prisma.booking.create = jest.fn().mockResolvedValue({ id: 'b9' });
    const expiresAt = new Date(Date.now() + 600000);
    prisma.booking.findUniqueOrThrow.mockResolvedValue({ id: 'b9', bookingRef: 'NE-2026-0009', guestId: 'guest1', hostId: 'h1', status: 'PENDING', amount: 10000, currency: 'ZMW', expiresAt, property: { id: 'p1', name: 'Cabin', type: 'STAY' }, createdAt: new Date(), guest: {}, stayBooking: null, experienceBooking: null, transportBooking: null, payment: null });

    await service.create('guest1', {
      propertyId: 'p1', stayId: 's1', guests: 1,
      checkIn: '2027-01-02', checkOut: '2027-01-04',
    } as any);

    expect(bookingQueue.add).toHaveBeenCalledWith(
      BOOKING_HOLD_EXPIRED_JOB,
      { bookingId: 'b9' },
      expect.objectContaining({ jobId: 'booking-hold-expiry-b9', delay: expect.any(Number) }),
    );
  });

  it('marks an unpaid hold FAILED and releases its inventory once', async () => {
    const booking = { id: 'b1', bookingRef: 'R1', propertyId: 'p1', status: 'PENDING', paymentStatus: 'UNPAID', experienceBooking: { guests: 2, experienceSlot: { id: 'slot1' } }, stayBooking: null, transportBooking: null };
    prisma.booking.findUnique.mockResolvedValue(booking);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.property.findUnique.mockResolvedValue(null);
    prisma.experienceBooking.findUnique = jest
      .fn()
      .mockResolvedValue({ guests: 2, experienceSlot: { id: 'slot1' } });
    prisma.experienceSlot.update = jest.fn().mockResolvedValue({});

    await expect(service.expireHold('b1')).resolves.toBe(true);
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING', paymentStatus: 'UNPAID' }),
      data: { status: 'FAILED', expiresAt: null },
    }));
    expect(prisma.experienceSlot.update).toHaveBeenCalledWith({
      where: { id: 'slot1' },
      data: { booked: { decrement: 2 }, available: { increment: 2 } },
    });
    expect(notificationQueue.add).toHaveBeenCalledWith(
      BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
      { bookingId: 'b1' },
      expect.objectContaining({ jobId: 'hold-expired-notification-b1' }),
    );

    prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.expireHold('b1')).resolves.toBe(false);
  });

  it('changes details only on an open hold the guest owns', async () => {
    const open = { id: 'b1', guestId: 'u1', status: 'PENDING', expiresAt: new Date(Date.now() + 600000) };
    prisma.booking.findUnique.mockResolvedValue(open);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking.findUniqueOrThrow.mockResolvedValue({ id: 'b1', bookingRef: 'R1', status: 'PENDING', amount: 100, currency: 'ZMW', propertyId: 'p1', guestId: 'u1', hostId: 'h1', customerName: 'New Name', property: { id: 'p1', name: 'Cabin' }, createdAt: new Date(), guest: {}, stayBooking: null, experienceBooking: null, transportBooking: null, payment: null });

    await expect(
      service.updateDetails('b1', 'u1', { customerName: 'New Name' }),
    ).resolves.toMatchObject({ customer: { name: 'New Name' } });
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'b1', guestId: 'u1', status: 'PENDING' }),
    }));

    prisma.booking.findUnique.mockResolvedValue({ ...open, status: 'FAILED' });
    await expect(
      service.updateDetails('b1', 'u1', { customerName: 'Late' }),
    ).rejects.toBeInstanceOf(ConflictException);

    prisma.booking.findUnique.mockResolvedValue(open);
    await expect(
      service.updateDetails('b1', 'u9', { customerName: 'Other' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.updateDetails('b1', 'u1', { customerName: 'Stale' }),
    ).rejects.toBeInstanceOf(ConflictException);

    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.updateDetails('b1', 'u1', {})).rejects.toBeInstanceOf(BadRequestException);
  });
});
