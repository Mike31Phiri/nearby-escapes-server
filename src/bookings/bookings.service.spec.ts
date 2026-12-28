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

    expect(result.amount).toBe(6000);
    expect(prisma.transportInventory.update).toHaveBeenCalledWith({
      where: { id: 'ti1' },
      data: { availableSeats: { decrement: 3 } },
    });
    expect(prisma.transportBooking.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ transportId: 't1', seats: 3 }) }),
    );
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
