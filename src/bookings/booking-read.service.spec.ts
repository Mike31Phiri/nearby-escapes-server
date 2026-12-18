import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookingReadService } from './booking-read.service';

describe('BookingReadService', () => {
  let prisma: any;
  let service: BookingReadService;
  beforeEach(() => {
    prisma = { booking: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() }, packageBooking: { findMany: jest.fn().mockResolvedValue([]) } };
    service = new BookingReadService(prisma);
  });

  it('groups bookings and returns a category-filtered page', async () => {
    prisma.booking.findMany.mockResolvedValue([
      { id: 'b-later', bookingRef: 'B-2', status: 'CONFIRMED', amount: 2000, currency: 'ZMW', guestId: 'u1', hostId: 'h1', property: { id: 'p1', name: 'Stay', type: 'STAY', location: 'Town' }, createdAt: new Date('2026-12-11T00:00:00Z') },
      { id: 'b-earlier', bookingRef: 'B-1', status: 'CANCELLED', amount: 1000, currency: 'ZMW', guestId: 'u1', hostId: 'h1', property: { id: 'p1', name: 'Stay', type: 'STAY', location: 'Town' }, createdAt: new Date('2026-12-10T00:00:00Z') },
    ]);
    prisma.packageBooking.findMany.mockResolvedValue([
      { id: 'pkg-later', status: 'COMPLETED', startDate: new Date('2026-12-10T00:00:00Z'), amount: 1000, currency: 'ZMW', package: { inclusions: [] }, createdAt: new Date('2026-12-11T00:00:00Z') },
      { id: 'pkg-earlier', status: 'CANCELLED', startDate: new Date('2026-12-09T00:00:00Z'), amount: 1000, currency: 'ZMW', package: { inclusions: [] }, createdAt: new Date('2026-12-10T00:00:00Z') },
    ]);
    await expect(service.getGuestBookingsGrouped('u1')).resolves.toMatchObject({ stats: { totalBookingsCount: 4 } });
    prisma.booking.findMany.mockResolvedValue([]);
    prisma.packageBooking.findMany.mockResolvedValue([]);
    await expect(service.getGuestBookingsGrouped('u1')).resolves.toMatchObject({ stats: { totalBookingsCount: 0 } });
    await expect(service.getGuestBookings('u1', { category: 'upcoming', page: 0, limit: 0 } as any)).resolves.toEqual([]);
    expect(prisma.booking.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { guestId: 'u1' } }));
  });

  it('finds a booking for an involved party and rejects missing or unrelated records', async () => {
    prisma.booking.findFirst.mockResolvedValue({ id: 'b1', bookingRef: 'R1', propertyId: 'p1', guestId: 'u1', hostId: 'h1', amount: 1000, currency: 'ZMW', status: 'CONFIRMED', createdAt: new Date() });
    await expect(service.findOne('R1', 'u1', 'CUSTOMER')).resolves.toMatchObject({ id: 'b1' });
    await expect(service.findOne('R1', 'other', 'CUSTOMER')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.booking.findFirst.mockResolvedValue(null);
    await expect(service.findOne('missing', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('requires a paid receipt and returns receipt fields for an owner', async () => {
    prisma.booking.findFirst.mockResolvedValue({ id: 'b1', bookingRef: 'R1', guestId: 'u1', hostId: 'h1', currency: 'ZMW', property: { name: 'Cabin' }, payment: { status: 'PAID', amount: 1000, provider: 'DPO', providerRef: 't1', receiptUrl: null, updatedAt: new Date(), createdAt: new Date() } });
    await expect(service.getReceipt('R1', 'u1', 'CUSTOMER')).resolves.toMatchObject({ bookingRef: 'R1', propertyName: 'Cabin', status: 'paid' });
    prisma.booking.findFirst.mockResolvedValue({ guestId: 'u1', hostId: 'h1', payment: null });
    await expect(service.getReceipt('R1', 'u1', 'CUSTOMER')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('filters personal bookings by guest or host', async () => {
    prisma.booking.findMany.mockResolvedValue([]);
    await expect(service.findMyBookings('u1')).resolves.toEqual([]);
    expect(prisma.booking.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { guestId: 'u1' } }));
    await service.findMyBookings('h1', 'host');
    expect(prisma.booking.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { hostId: 'h1' } }));
  });

  it('formats package bookings and omits package reads for host views', async () => {
    prisma.booking.findMany.mockResolvedValue([{ id: 'b-old', bookingRef: 'B-1', status: 'CONFIRMED', amount: 500, currency: 'ZMW', guestId: 'u1', hostId: 'h1', property: { name: 'Old stay', type: 'STAY', location: 'Town' }, createdAt: new Date('2026-01-01T00:00:00Z') }]);
    prisma.packageBooking.findMany.mockResolvedValue([{
      id: 'pb1', bookingRef: 'PKG-1', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000),
      amount: 12000, currency: 'ZMW', guests: 2, startDate: new Date('2027-01-02T00:00:00Z'),
      guestId: 'u1', customerName: 'Guest', customerEmail: 'guest@example.com', customerPhone: '0970000000',
      package: { id: 'pkg1', slug: 'river-trip', title: 'River Trip', imageUrl: null, pricePerGuest: 6000, inclusions: [{ property: { location: 'Livingstone', images: [{ url: '/river.jpg' }] } }] },
      invoice: null, createdAt: new Date(), updatedAt: new Date(), payment: { status: 'PENDING' },
    }, {
      id: 'pb2', bookingRef: 'PKG-2', status: 'CANCELLED', amount: 1000, currency: 'ZMW', guests: 1,
      startDate: new Date('2027-01-03T00:00:00Z'), guestId: 'u1', customerName: 'Guest', customerEmail: 'guest@example.com', customerPhone: '0970000000',
      package: { id: 'pkg2', slug: 'lake-trip', title: 'Lake Trip', imageUrl: '/lake.jpg', pricePerGuest: 1000, inclusions: [] },
      invoice: null, createdAt: new Date(Date.now() + 1000), updatedAt: new Date(), paymentStatus: 'PAID',
    }]);
    await expect(service.findMyBookings('u1')).resolves.toMatchObject([{ type: 'package' }, { type: 'package' }, { type: 'stay' }]);
    await service.findMyBookings('h1', 'host');
    expect(prisma.packageBooking.findMany).toHaveBeenCalledTimes(1);
  });
});
