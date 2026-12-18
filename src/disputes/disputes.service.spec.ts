import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookingStatus, DisputeStatus, Role } from '@prisma/client';
import { DisputesService } from './disputes.service';

describe('DisputesService', () => {
  let prisma: any;
  let service: DisputesService;
  const booking = {
    id: 'b1', bookingRef: 'REF1', guestId: 'u1', hostId: 'h1',
    guest: { id: 'u1', name: 'Guest' }, host: { id: 'h1', name: 'Host' },
    property: { name: 'Stay', type: 'STAY' }, amount: 1000,
    status: 'COMPLETED', updatedAt: new Date(),
  };
  beforeEach(() => {
    prisma = {
      booking: { findUnique: jest.fn() },
      dispute: { findFirst: jest.fn(), create: jest.fn(), findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    };
    service = new DisputesService(prisma);
    jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
  });

  it('creates a dispute for an involved guest', async () => {
    prisma.booking.findUnique.mockResolvedValue(booking);
    prisma.dispute.findFirst.mockResolvedValue(null);
    prisma.dispute.create.mockResolvedValue({ id: 'd1', bookingRef: 'REF1' });
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'b1', reason: 'OTHER', description: 'Details' } as any))
      .resolves.toMatchObject({ dispute: { id: 'd1' }, message: expect.any(String) });
    expect(prisma.dispute.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ raisedBy: 'GUEST', raisedById: 'u1' }) }));
  });

  it('rejects missing, unrelated, ineligible, stale, and duplicate disputes', async () => {
    prisma.booking.findUnique.mockResolvedValue(null);
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'x' } as any)).rejects.toBeInstanceOf(NotFoundException);
    prisma.booking.findUnique.mockResolvedValue({ ...booking, guestId: 'x', hostId: 'y' });
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'b1' } as any)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.booking.findUnique.mockResolvedValue({ ...booking, status: 'PENDING' });
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'b1' } as any)).rejects.toBeInstanceOf(BadRequestException);
    prisma.booking.findUnique.mockResolvedValue({ ...booking, updatedAt: new Date('2020-01-01') });
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'b1' } as any)).rejects.toBeInstanceOf(BadRequestException);
    prisma.booking.findUnique.mockResolvedValue(booking);
    prisma.dispute.findFirst.mockResolvedValue({ id: 'd1' });
    await expect(service.create('u1', 'CUSTOMER' as Role, { bookingId: 'b1' } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists caller disputes and admin pages with optional status', async () => {
    prisma.dispute.findMany.mockResolvedValue([{ id: 'd1' }]);
    await expect(service.findMine('u1')).resolves.toEqual({ total: 1, disputes: [{ id: 'd1' }] });
    prisma.dispute.count.mockResolvedValue(1);
    await expect(service.findAll(2, 10, 'OPEN')).resolves.toMatchObject({ total: 1, page: 2, limit: 10, disputes: [{ id: 'd1' }] });
    expect(prisma.dispute.count).toHaveBeenCalledWith({ where: { status: 'OPEN' } });
  });

  it('updates a dispute and stamps resolution statuses', async () => {
    prisma.dispute.findUnique.mockResolvedValue({ id: 'd1' });
    prisma.dispute.update.mockResolvedValue({ id: 'd1', status: DisputeStatus.RESOLVED_GUEST });
    await expect(service.update('d1', { status: DisputeStatus.RESOLVED_GUEST } as any)).resolves.toMatchObject({ id: 'd1' });
    expect(prisma.dispute.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resolvedAt: expect.any(Date) }) }));
  });

  it('rejects updating a missing dispute', async () => {
    prisma.dispute.findUnique.mockResolvedValue(null);
    await expect(service.update('missing', { status: DisputeStatus.OPEN } as any)).rejects.toBeInstanceOf(NotFoundException);
  });
});
