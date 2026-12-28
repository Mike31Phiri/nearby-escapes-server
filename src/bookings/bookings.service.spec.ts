import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BookingsService } from './bookings.service';

const duplicateKeyError = () =>
  new Prisma.PrismaClientKnownRequestError('duplicate key', {
    code: 'P2002',
    clientVersion: 'test',
  });

const stayListing = () => ({
  id: 'l1',
  type: 'STAY',
  currencyCode: 'ZMW',
  partner,
  stay: {
    id: 's1',
    roomTypes: [{ id: 'rt1', name: 'Cabin', maxGuests: 4, baseRate: 10000 }],
    rateTypes: [],
  },
  escape: null,
  transport: null,
});

const partner = {
  userId: 'h1',
  businessName: 'Host Co',
  phone: '0970000001',
  user: { id: 'h1', name: 'Host', email: 'host@example.com', phone: '0970000001' },
};

const baseBooking = (over: Record<string, any> = {}) => ({
  id: 'b1',
  bookingRef: 'NE-2026-0001',
  propertyId: 'l1',
  guestId: 'g1',
  hostId: 'h1',
  type: 'STAY',
  status: 'PENDING',
  paymentStatus: 'UNPAID',
  amount: 18000,
  currency: 'ZMW',
  expiresAt: new Date(Date.now() + 600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  customerName: 'Guest',
  customerPhone: '0970000000',
  customerEmail: 'guest@example.com',
  specialRequests: null,
  property: {
    id: 'l1',
    title: 'Cabin',
    city: 'Town',
    type: 'STAY',
    currencyCode: 'ZMW',
    partner,
  },
  guest: { name: 'Guest', email: 'guest@example.com', phone: '0970000000' },
  payment: null,
  payout: null,
  stayBooking: null,
  experienceBooking: null,
  transportBooking: null,
  ...over,
});

describe('BookingsService', () => {
  let prisma: any;
  let service: BookingsService;

  beforeEach(() => {
    prisma = {
      booking: {
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
      },
      listing: { findUnique: jest.fn(), findFirst: jest.fn() },
      user: { findUnique: jest.fn(), create: jest.fn() },
      stayInventory: {
        findMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      stayBooking: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      escapeInventory: {
        findMany: jest.fn(),
        update: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      experienceBooking: { create: jest.fn(), findUnique: jest.fn() },
      transportInventory: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      transportBooking: { create: jest.fn(), findUnique: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'inv1' }]),
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    service = new BookingsService(prisma);
  });

  it('requires a listing identifier when creating a booking', async () => {
    await expect(service.create(undefined, {} as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a stay booking with guest-tier discount and per-night inventory', async () => {
    prisma.listing.findUnique.mockResolvedValue({
      id: 'l1',
      type: 'STAY',
      status: 'ACTIVE',
      currencyCode: 'ZMW',
      partner,
      stay: {
        id: 's1',
        roomTypes: [{ id: 'rt1', name: 'Cabin', maxGuests: 4, baseRate: 10000, currencyCode: 'ZMW' }],
        rateTypes: [
          {
            id: 'rr1',
            roomTypeId: 'rt1',
            inventoryId: null,
            minGuests: 1,
            maxGuests: 4,
            baseRate: 10000,
            qualifyingPeople: 3,
            discountRate: 10,
            isPercent: true,
          },
        ],
      },
      escape: null,
      transport: null,
    });
<<<<<<< HEAD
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
=======
    prisma.stayInventory.findMany.mockResolvedValue([
      { id: 'inv1', roomTypeId: 'rt1', date: new Date('2027-01-02T00:00:00Z'), availableUnits: 2, rateOverride: null },
      { id: 'inv2', roomTypeId: 'rt1', date: new Date('2027-01-03T00:00:00Z'), availableUnits: 2, rateOverride: null },
    ]);
    prisma.user.findUnique.mockResolvedValue({ id: 'g1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    prisma.booking.create.mockResolvedValue({ id: 'b1' });
    const created = baseBooking({
      amount: 18000,
      stayBooking: {
        checkIn: new Date('2027-01-02T00:00:00Z'),
        checkOut: new Date('2027-01-04T00:00:00Z'),
        guests: 3,
      },
>>>>>>> 75c823f3e6a058d97b5117338184d8471e5c2b45
    });
    prisma.booking.findUniqueOrThrow.mockResolvedValue(created);

    const result = await service.create('g1', {
      listingId: 'l1',
      guests: 3,
      checkIn: '2027-01-02',
      checkOut: '2027-01-04',
    } as any);

    expect(result).toMatchObject({ success: true, bookingId: 'b1', amount: 18000 });
    expect(prisma.stayInventory.update).toHaveBeenCalledTimes(2);
    expect(prisma.stayInventory.update).toHaveBeenCalledWith({
      where: { id: 'inv1' },
      data: { availableUnits: { decrement: 1 } },
    });
    expect(prisma.stayBooking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ stayId: 's1', stayInventoryId: 'inv1', units: 1 }),
      }),
    );
  });

  it('creates an escape booking from the slot inventory with a fixed group discount', async () => {
    prisma.listing.findUnique.mockResolvedValue({
      id: 'l1',
      type: 'ESCAPE',
      status: 'ACTIVE',
      currencyCode: 'ZMW',
      partner,
      stay: null,
      escape: {
        id: 'e1',
        slots: [{ id: 'sl1', startTime: '10:00', endTime: '13:00', maxSpots: 4 }],
        rateTypes: [
          {
            slotId: 'sl1',
            inventoryId: null,
            minGuests: 1,
            maxGuests: 4,
            baseRate: 5000,
            qualifyingPeople: 4,
            discountRate: 1000,
            isPercent: false,
          },
        ],
      },
      transport: null,
    });
    prisma.escapeInventory.findMany.mockResolvedValue([
      { id: 'ei1', slotId: 'sl1', date: new Date('2027-02-01T00:00:00Z'), availableSpots: 5, rateOverride: null },
    ]);
    prisma.user.findUnique.mockResolvedValue({ id: 'g1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    prisma.booking.create.mockResolvedValue({ id: 'b1' });
    prisma.booking.findUniqueOrThrow.mockResolvedValue(baseBooking({ type: 'ESCAPE', amount: 16000 }));

    const result = await service.create('g1', {
      propertyId: 'l1',
      guests: 4,
      date: '2027-02-01',
    } as any);

    expect(result.amount).toBe(16000);
    expect(prisma.escapeInventory.update).toHaveBeenCalledWith({
      where: { id: 'ei1' },
      data: { availableSpots: { decrement: 4 } },
    });
    expect(prisma.experienceBooking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          experienceId: 'e1',
          experienceSlotId: 'sl1',
          guests: 4,
          ratePerGuest: 4000,
        }),
      }),
    );
  });

  it('creates a transport booking from the departure seats and rate tier', async () => {
    prisma.listing.findUnique.mockResolvedValue({
      id: 'l1',
      type: 'TRANSPORT',
      status: 'ACTIVE',
      currencyCode: 'ZMW',
      partner,
      stay: null,
      escape: null,
      transport: {
        id: 't1',
        originName: 'Lusaka',
        destinationName: 'Livingstone',
        transportType: { name: 'Bus' },
        vehicleType: { name: 'Coach', seatCapacity: 40 },
        rateTypes: [{ inventoryId: null, minGuests: 1, maxGuests: 4, baseRate: 2000 }],
      },
    });
    prisma.transportInventory.findUnique.mockResolvedValue({
      id: 'ti1',
      transportId: 't1',
      departureDatetime: new Date('2027-03-01T08:00:00Z'),
      availableSeats: 4,
      rateOverride: null,
    });
    prisma.user.findUnique.mockResolvedValue({ id: 'g1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '0970000000' });
    prisma.booking.create.mockResolvedValue({ id: 'b1' });
    prisma.booking.findUniqueOrThrow.mockResolvedValue(baseBooking({ type: 'TRANSPORT', amount: 6000 }));

    const result = await service.create('g1', { propertyId: 'l1', guests: 3, transportId: 'ti1' } as any);

<<<<<<< HEAD
    prisma.booking.findMany.mockResolvedValue([expired]);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.handleExpiredHolds()).resolves.toBeUndefined();
  });

  it('checks missing booking during host check-in', async () => {
    prisma.booking.findFirst.mockResolvedValue(null);
<<<<<<< HEAD
    await expect(service.checkIn('b1', 'h1', {} as any)).rejects.toBeInstanceOf(NotFoundException);
=======
    await expect(service.checkIn('b1', 'h1')).rejects.toBeInstanceOf(NotFoundException);
>>>>>>> 301cb435aec5cb80879f7dcec7170c526483ef7f
=======
    expect(result.amount).toBe(6000);
    expect(prisma.transportInventory.update).toHaveBeenCalledWith({
      where: { id: 'ti1' },
      data: { availableSeats: { decrement: 3 } },
    });
    expect(prisma.transportBooking.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ transportId: 't1', seats: 3 }) }),
    );
>>>>>>> 75c823f3e6a058d97b5117338184d8471e5c2b45
  });

  it('subtracts inventory first and returns the first booking for a repeated idempotency key', async () => {
    prisma.listing.findUnique.mockResolvedValue(stayListing());
    prisma.stayInventory.findMany.mockResolvedValue([
      { id: 'inv1', roomTypeId: 'rt1', date: new Date('2027-01-02T00:00:00Z'), rateOverride: null },
    ]);
    prisma.user.findUnique.mockResolvedValue({ id: 'g1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '097' });
    const existing = baseBooking({ id: 'b0' });
    prisma.booking.create.mockRejectedValue(duplicateKeyError());
    prisma.booking.findFirst.mockResolvedValue(existing);

    const result = await service.create('g1', {
      listingId: 'l1',
      guests: 1,
      checkIn: '2027-01-02',
      checkOut: '2027-01-03',
      idempotencyKey: 'checkout-abc',
    } as any);

    expect(result.bookingId).toBe('b0');
    expect(prisma.stayInventory.update).toHaveBeenCalledWith({
      where: { id: 'inv1' },
      data: { availableUnits: { decrement: 1 } },
    });
    expect(prisma.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ idempotencyKey: 'checkout-abc' }),
      }),
    );
  });

  it('rejects an idempotency key that belongs to another listing', async () => {
    prisma.listing.findUnique.mockResolvedValue(stayListing());
    prisma.stayInventory.findMany.mockResolvedValue([
      { id: 'inv1', roomTypeId: 'rt1', date: new Date('2027-01-02T00:00:00Z'), rateOverride: null },
    ]);
    prisma.user.findUnique.mockResolvedValue({ id: 'g1', role: 'GUEST', email: 'guest@example.com', name: 'Guest', phone: '097' });
    prisma.booking.create.mockRejectedValue(duplicateKeyError());
    prisma.booking.findFirst.mockResolvedValue(baseBooking({ id: 'b0', propertyId: 'other' }));

    await expect(
      service.create('g1', {
        listingId: 'l1',
        guests: 1,
        checkIn: '2027-01-02',
        checkOut: '2027-01-03',
        idempotencyKey: 'checkout-abc',
      } as any),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('marks an unpaid hold FAILED and gives escape spots back once', async () => {
    const date = new Date('2027-02-01T00:00:00Z');
    prisma.booking.findUnique.mockResolvedValue({
      id: 'b1',
      bookingRef: 'R1',
      propertyId: 'l1',
      status: 'PENDING',
      paymentStatus: 'UNPAID',
      stayBooking: null,
      experienceBooking: {
        guests: 2,
        experienceId: 'e1',
        experienceSlotId: 'sl1',
        date,
      },
      transportBooking: null,
    });
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.experienceBooking.findUnique.mockResolvedValue({
      guests: 2,
      experienceId: 'e1',
      experienceSlotId: 'sl1',
      date,
    });

    await expect(service.expireHold('b1')).resolves.toBe(true);
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'b1', status: 'PENDING', paymentStatus: 'UNPAID' }),
        data: { status: 'FAILED', expiresAt: null },
      }),
    );
    expect(prisma.escapeInventory.updateMany).toHaveBeenCalledWith({
      where: { escapeId: 'e1', slotId: 'sl1', date },
      data: { availableSpots: { increment: 2 } },
    });

    prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.expireHold('b1')).resolves.toBe(false);
  });

  it('releases a pending hold and restores each stay night', async () => {
    const booking = {
      id: 'b1',
      propertyId: 'l1',
      guestId: 'g1',
      status: 'PENDING',
      stayBooking: { stayId: 's1', units: 1 },
      experienceBooking: null,
      transportBooking: null,
    };
    prisma.booking.findUnique.mockResolvedValue(booking);
    prisma.booking.update.mockResolvedValue({ ...booking, status: 'CANCELLED' });
    prisma.stayBooking.findUnique.mockResolvedValue({
      bookingId: 'b1',
      stayId: 's1',
      units: 1,
      checkIn: new Date('2027-01-02T00:00:00Z'),
      checkOut: new Date('2027-01-04T00:00:00Z'),
      stayInventory: { roomTypeId: 'rt1' },
    });

    await expect(service.releaseHold('b1', 'g1')).resolves.toMatchObject({ success: true });
    expect(prisma.stayInventory.updateMany).toHaveBeenCalledWith({
      where: {
        stayId: 's1',
        roomTypeId: 'rt1',
        date: {
          in: [new Date('2027-01-02T00:00:00Z'), new Date('2027-01-03T00:00:00Z')],
        },
      },
      data: { availableUnits: { increment: 1 } },
    });

    await expect(service.releaseHold('b1', 'other')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('changes details only on an open hold the guest owns', async () => {
    const open = { id: 'b1', guestId: 'u1', status: 'PENDING', expiresAt: new Date(Date.now() + 600000) };
    prisma.booking.findUnique.mockResolvedValue(open);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking.findUniqueOrThrow.mockResolvedValue(
      baseBooking({
        id: 'b1',
        guestId: 'u1',
        customerName: 'New Name',
        property: { id: 'l1', title: 'Cabin', city: 'Town', type: 'STAY', partner },
      }),
    );

    await expect(
      service.updateDetails('b1', 'u1', { customerName: 'New Name' }),
    ).resolves.toMatchObject({ customer: { name: 'New Name' } });

    prisma.booking.findUnique.mockResolvedValue({ ...open, status: 'FAILED' });
    await expect(
      service.updateDetails('b1', 'u1', { customerName: 'Late' }),
    ).rejects.toBeInstanceOf(ConflictException);

    prisma.booking.findUnique.mockResolvedValue(open);
    await expect(
      service.updateDetails('b1', 'u9', { customerName: 'Other' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a guest without an account send the email on the hold', async () => {
    const open = { id: 'b1', guestId: 'placeholder', status: 'PENDING', expiresAt: new Date(Date.now() + 600000) };
    prisma.booking.findUnique.mockResolvedValue(open);
    prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking.findUniqueOrThrow.mockResolvedValue(
      baseBooking({ id: 'b1', guestId: 'placeholder', customerEmail: 'walker@example.com' }),
    );

    await expect(
      service.updateDetails('b1', undefined, { customerEmail: 'walker@example.com' }),
    ).resolves.toMatchObject({ customer: { email: 'walker@example.com' } });
    expect(prisma.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ guestId: expect.anything() }),
        data: { customerEmail: 'walker@example.com' },
      }),
    );
  });
});
