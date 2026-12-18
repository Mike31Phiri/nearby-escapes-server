import { NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const createdAt = new Date('2024-01-15T00:00:00.000Z');
  let prisma: any;
  let service: UsersService;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn() },
      review: { aggregate: jest.fn() },
    };
    service = new UsersService(prisma);
  });

  it('returns a profile with booking and review counts', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1', name: 'Ada', email: 'ada@example.com', phone: null,
      avatar: null, role: 'CUSTOMER', createdAt, bookingsAsGuest: [{}, {}],
    });
    prisma.review.aggregate.mockResolvedValue({ _count: { id: 3 } });

    await expect(service.getProfile('u1')).resolves.toMatchObject({
      id: 'u1', role: 'customer', stats: { totalBookings: 2, totalReviews: 3 },
    });
  });

  it('throws when the requested profile does not exist', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.getProfile('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.review.aggregate).not.toHaveBeenCalled();
  });

  it('returns the public host profile approval state', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'h1', name: 'Host', avatar: null, role: 'HOST',
      verificationStatus: 'VERIFIED', createdAt,
    });
    await expect(service.getPublicProfile('h1')).resolves.toMatchObject({
      id: 'h1', role: 'host', businessName: 'Host', isApproved: true,
    });
  });

  it('throws when a public profile is missing', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.getPublicProfile('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates only supplied fields then returns the refreshed profile', async () => {
    const profile = { id: 'u1' };
    prisma.user.update.mockResolvedValue({});
    const getProfile = jest.spyOn(service, 'getProfile').mockResolvedValue(profile as any);
    await expect(service.updateProfile('u1', { name: 'New name' })).resolves.toBe(profile);
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { name: 'New name' } });
    expect(getProfile).toHaveBeenCalledWith('u1');
  });

  it('skips the write for an empty profile update', async () => {
    const getProfile = jest.spyOn(service, 'getProfile').mockResolvedValue({ id: 'u1' } as any);
    await service.updateProfile('u1', {});
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(getProfile).toHaveBeenCalledWith('u1');
  });
});
