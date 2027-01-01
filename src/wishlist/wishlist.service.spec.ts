import { NotFoundException } from '@nestjs/common';
import { WishlistService } from './wishlist.service';

describe('WishlistService', () => {
  let prisma: any;
  let service: WishlistService;
  const wishlist = { id: 'w1', userId: 'u1', createdAt: new Date(), updatedAt: new Date(), items: [] };
  const listing = {
    id: 'l1',
    type: 'STAY',
    title: 'Cabin',
    description: 'Lake view',
    city: 'Livingstone',
    currencyCode: 'ZMW',
    stay: { roomTypes: [{ baseRate: 50000 }] },
    escape: null,
    transport: null,
    images: [{ url: 'img' }],
    partner: { businessName: 'Host' },
    _count: { reviews: 2 },
    createdAt: new Date(),
  };

  beforeEach(() => {
    prisma = {
      wishlist: { findUnique: jest.fn(), create: jest.fn() },
      wishlistItem: {
        upsert: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
        create: jest.fn(),
      },
      listing: { findUnique: jest.fn() },
    };
    service = new WishlistService(prisma);
  });

  it('creates a wishlist on first read and maps its item details', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(null);
    prisma.wishlist.create.mockResolvedValue({ ...wishlist, items: [{ property: listing }] });
    await expect(service.getWishlist('u1')).resolves.toMatchObject({
      items: [{ id: 'l1', title: 'Cabin', city: 'Livingstone', price: 50000, hostName: 'Host', reviewCount: 2 }],
    });
  });

  it('adds an existing listing and returns the refreshed wishlist', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.listing.findUnique.mockResolvedValue({ id: 'l1' });
    const getWishlist = jest.spyOn(service, 'getWishlist').mockResolvedValue({ id: 'w1' } as any);
    await expect(service.addItem('u1', 'l1')).resolves.toEqual({ id: 'w1' });
    expect(prisma.wishlistItem.upsert).toHaveBeenCalled();
    expect(getWishlist).toHaveBeenCalledWith('u1');
  });

  it('rejects adding a missing listing', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.listing.findUnique.mockResolvedValue(null);
    await expect(service.addItem('u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes an item and rejects a missing wishlist', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    jest.spyOn(service, 'getWishlist').mockResolvedValue({} as any);
    await service.removeItem('u1', 'l1');
    expect(prisma.wishlistItem.deleteMany).toHaveBeenCalledWith({ where: { wishlistId: 'w1', propertyId: 'l1' } });
    prisma.wishlist.findUnique.mockResolvedValue(null);
    await expect(service.removeItem('u1', 'l1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns a page of saved listings and formats them', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.wishlistItem.findMany.mockResolvedValue([{ id: 'i1', createdAt: new Date('2024-01-01'), property: listing }]);
    prisma.wishlistItem.count.mockResolvedValue(1);
    await expect(service.getSavedListings('u1', 1, 12)).resolves.toMatchObject({
      items: [{ id: 'l1', city: 'Livingstone', price: 50000 }],
      total: 1,
      page: 1,
      limit: 12,
    });
  });

  it('toggles a saved listing off and on', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.listing.findUnique.mockResolvedValue({ id: 'l1' });
    prisma.wishlistItem.findUnique.mockResolvedValue({ id: 'i1' });
    prisma.wishlistItem.count.mockResolvedValue(0);
    await expect(service.toggleSavedListing('u1', 'l1')).resolves.toEqual({ listingId: 'l1', saved: false, totalSaved: 0 });
    expect(prisma.wishlistItem.delete).toHaveBeenCalledWith({ where: { id: 'i1' } });
    prisma.wishlistItem.findUnique.mockResolvedValue(null);
    prisma.wishlistItem.count.mockResolvedValue(1);
    await expect(service.toggleSavedListing('u1', 'l1')).resolves.toEqual({ listingId: 'l1', saved: true, totalSaved: 1 });
  });

  it('rejects toggling a missing listing and removes saved records idempotently', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.listing.findUnique.mockResolvedValue(null);
    await expect(service.toggleSavedListing('u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);

    prisma.wishlist.findUnique.mockResolvedValue(null);
    await expect(service.removeSavedListing('u1', 'l1')).resolves.toEqual({ listingId: 'l1', removed: true });
    expect(prisma.wishlistItem.deleteMany).not.toHaveBeenCalled();
  });
});
