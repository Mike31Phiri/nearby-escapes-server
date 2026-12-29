import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PackagesService } from './packages.service';
import {
  PACKAGE_CONFIRMED_NOTIFICATION_JOB,
  PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));
jest.mock('../notifications/notifications.service', () => ({ NotificationsService: class {} }));

describe('PackagesService', () => {
  let prisma: any;
  let bookingQueue: any;
  let notificationQueue: any;
  let receiptQueue: any;
  let service: PackagesService;
  const pkg = { id: 'p1', slug: 'trip', title: 'Trip', description: '', overview: '', imageUrl: null, pricePerGuest: 1000, currency: 'ZMW', status: 'DRAFT', publishedAt: null, inclusions: [], deletedAt: null };
  beforeEach(() => {
    prisma = {
      package: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      packageBooking: { findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
      user: { findUnique: jest.fn(), create: jest.fn() },
      listing: { findUnique: jest.fn().mockResolvedValue({ id: 'p1' }), findFirst: jest.fn().mockResolvedValue({ id: 'p1', type: 'TRANSPORT' }) },
      transport: { findFirst: jest.fn().mockResolvedValue({ id: 't1' }) },
      $transaction: jest.fn((fn: any) => fn(prisma)),
    };
    bookingQueue = { add: jest.fn() };
    notificationQueue = { add: jest.fn().mockResolvedValue(undefined) };
    receiptQueue = { add: jest.fn().mockResolvedValue(undefined) };
    const availability = { lockPackageInventory: jest.fn() };
    service = new PackagesService(prisma, bookingQueue, notificationQueue, receiptQueue, availability as any);
  });

  it('lists published packages and maps their public fields', async () => {
    prisma.package.findMany.mockResolvedValue([{ ...pkg, inclusions: [] }]);
    await expect(service.listPublished()).resolves.toMatchObject([{ id: 'p1', pricePerGuestNgwee: 1000 }]);
  });

  it('finds a published package or returns not found', async () => {
    prisma.package.findFirst.mockResolvedValue({ ...pkg, status: 'PUBLISHED', inclusions: [] });
    await expect(service.findPublished('trip')).resolves.toMatchObject({ id: 'p1' });
    prisma.package.findFirst.mockResolvedValue(null);
    await expect(service.findPublished('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates a package and rejects insufficient distinct inclusions and payout overflow', async () => {
    await expect(service.create('admin', { title: 'Trip', description: '', inclusions: [{ propertyId: 'p1' }], pricePerGuestNgwee: 100 } as any)).rejects.toBeInstanceOf(BadRequestException);
    const items = [
      { propertyId: 'p1', type: 'TRANSPORT', transportId: 't1', title: 'One', hostPayoutPerGuestNgwee: 80 },
      { propertyId: 'p2', type: 'TRANSPORT', transportId: 't2', title: 'Two', hostPayoutPerGuestNgwee: 80 },
    ];
    await expect(service.create('admin', { title: 'Trip', description: '', inclusions: items, pricePerGuestNgwee: 100 } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects missing or published packages during update and updates a draft', async () => {
    prisma.package.findFirst.mockResolvedValue(null);
    await expect(service.update('p1', {} as any)).rejects.toBeInstanceOf(NotFoundException);
    prisma.package.findFirst.mockResolvedValue({ ...pkg, status: 'PUBLISHED' });
    await expect(service.update('p1', {} as any)).rejects.toBeInstanceOf(ConflictException);
    prisma.package.findFirst.mockResolvedValue(pkg);
    prisma.package.update.mockResolvedValue(pkg);
    await expect(service.update('p1', { title: ' Updated ' } as any)).resolves.toEqual(pkg);
  });

  it('enforces publish requirements and handles unpublish and remove', async () => {
    prisma.package.findFirst.mockResolvedValue(null);
    await expect(service.publish('missing')).rejects.toBeInstanceOf(NotFoundException);
    prisma.package.findFirst.mockResolvedValue({ ...pkg, inclusions: [{}, {}] });
    prisma.package.update.mockResolvedValue({ status: 'PUBLISHED' });
    await expect(service.publish('p1')).resolves.toMatchObject({ status: 'PUBLISHED' });
    prisma.package.findFirst.mockResolvedValue(pkg);
    await expect(service.unpublish('p1')).resolves.toEqual({ status: 'PUBLISHED' });
    prisma.package.findFirst.mockResolvedValue({ ...pkg, bookings: [{ id: 'b1' }] });
    await expect(service.remove('p1')).rejects.toBeInstanceOf(ConflictException);
    prisma.package.findFirst.mockResolvedValue({ ...pkg, bookings: [] });
    prisma.package.update.mockResolvedValue({});
    await expect(service.remove('p1')).resolves.toEqual({ id: 'p1', deleted: true });
  });

  it('validates package booking dates and booking ownership', async () => {
    await expect(service.book(undefined, 'trip', { startDate: 'bad' } as any)).rejects.toBeInstanceOf(BadRequestException);
    prisma.packageBooking.findUnique.mockResolvedValue(null);
    await expect(service.findBooking('missing', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(NotFoundException);
    prisma.packageBooking.findUnique.mockResolvedValue({ guestId: 'u2', bookings: [] });
    await expect(service.findBooking('R1', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(NotFoundException);
    prisma.packageBooking.findUnique.mockResolvedValue({ id: 'b1', bookingRef: 'R1', guestId: 'u2', bookings: [], package: { inclusions: [] }, guests: 1 });
    await expect(service.findBooking('R1', 'admin', 'ADMIN')).resolves.toMatchObject({ bookingRef: 'R1' });
  });

  it('releases a pending hold and rejects missing, foreign, or non-pending bookings', async () => {
    prisma.packageBooking.findUnique.mockResolvedValue(null);
    await expect(service.releaseHold('R1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    prisma.packageBooking.findUnique.mockResolvedValue({ id: 'b1', guestId: 'u2', status: 'PENDING', bookings: [] });
    await expect(service.releaseHold('R1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    prisma.packageBooking.findUnique.mockResolvedValue({ id: 'b1', guestId: 'u1', status: 'CONFIRMED', bookings: [] });
    await expect(service.releaseHold('R1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('expires a hold only when transition succeeds and processes overdue rows', async () => {
    prisma.packageBooking.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.expireHold('b1')).resolves.toBe(false);
    prisma.packageBooking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking = { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() };
    prisma.transportInventory = { update: jest.fn() };
    prisma.packageBooking.findMany.mockResolvedValue([{ id: 'b2' }]);
    await expect(service.expireHold('b1')).resolves.toBe(true);
    expect(notificationQueue.add).toHaveBeenCalledWith(
      PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
      { packageBookingId: 'b1' },
      expect.objectContaining({ jobId: 'package-hold-expired-notification-b1' }),
    );
    await service.expireOverdueHolds();
  });

  it('confirms a paid package booking and queues one notification and one receipt', async () => {
    prisma.packageBooking.updateMany.mockResolvedValue({ count: 1 });
    prisma.booking = {
      count: jest.fn().mockResolvedValue(2),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
    };
    prisma.packageBooking.findUnique.mockResolvedValue({
      bookingRef: 'NEP-2026-000001', guestId: 'g1', status: 'CONFIRMED', paymentStatus: 'PAID',
    });
    await service.confirmPaid('pb1', new Date());
    expect(prisma.booking.updateMany).toHaveBeenCalled();
    expect(notificationQueue.add).toHaveBeenCalledWith(
      PACKAGE_CONFIRMED_NOTIFICATION_JOB,
      { packageBookingId: 'pb1', bookingRef: 'NEP-2026-000001', guestId: 'g1' },
      expect.objectContaining({ jobId: 'package-confirmed-notification-pb1' }),
    );
    expect(receiptQueue.add).toHaveBeenCalledWith(
      PACKAGE_RECEIPT_GENERATION_JOB,
      { packageBookingId: 'pb1', bookingRef: 'NEP-2026-000001' },
      expect.objectContaining({ jobId: 'package-receipt-pb1' }),
    );
  });

  it('queues a late payment notice when the package hold already closed', async () => {
    prisma.packageBooking.updateMany.mockResolvedValue({ count: 0 });
    prisma.packageBooking.findUnique.mockResolvedValue({
      bookingRef: 'NEP-2026-000002', guestId: 'g1', status: 'CANCELLED', paymentStatus: 'UNPAID',
    });
    receiptQueue.add.mockClear();
    await service.confirmPaid('pb2', new Date());
    expect(notificationQueue.add).toHaveBeenCalledWith(
      PACKAGE_PAYMENT_LATE_JOB,
      { packageBookingId: 'pb2' },
      expect.objectContaining({ jobId: 'package-late-payment-pb2' }),
    );
    expect(receiptQueue.add).not.toHaveBeenCalled();
  });

  it('formats public package data and deterministic calendar increments', () => {
    const mapped = (service as any).toPublicPackage({ ...pkg, inclusions: [{ id: 'i1', type: 'STAY', title: 'Stay', property: { id: 'p1', name: 'Cabin', type: 'STAY', images: [] }, stay: { id: 's1', name: 'Room' } }] });
    expect(mapped.inclusions[0]).toMatchObject({ type: 'stay', property: { coverImage: null }, unit: { id: 's1' } });
    expect((service as any).addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect((service as any).inclusionDetails()).toHaveProperty('stay');
    expect((service as any).slugify('Two Places')).toMatch(/^two-places-[a-z0-9]+$/);
  });
});
