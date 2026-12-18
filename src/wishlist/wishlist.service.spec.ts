import { NotFoundException } from '@nestjs/common';
import { WishlistService } from './wishlist.service';

describe('WishlistService', () => {
  let prisma: any;
  let service: WishlistService;
  const wishlist = { id: 'w1', userId: 'u1', createdAt: new Date(), updatedAt: new Date(), items: [] };
  beforeEach(() => {
    prisma = {
      wishlist: { findUnique: jest.fn(), create: jest.fn() },
      wishlistItem: { upsert: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn(), delete: jest.fn(), create: jest.fn() },
      property: { findUnique: jest.fn() },
    };
    service = new WishlistService(prisma);
  });

  it('creates a wishlist on first read and maps its item details', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(null);
    prisma.wishlist.create.mockResolvedValue({ ...wishlist, items: [{ property: {
      id: 'p1', type: 'STAY', name: 'Cabin', description: '', location: 'Lake', currency: 'ZMW', createdAt: new Date(),
      stays: [{ rate: 5000 }], images: [{ url: 'img' }], host: { name: 'Host' }, _count: { reviews: 2 },
    } }] });
    await expect(service.getWishlist('u1')).resolves.toMatchObject({ items: [{ id: 'p1', price: 5000, thumbnailUrl: 'img', hostName: 'Host' }] });
  });

  it('adds an existing property and returns the refreshed wishlist', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.property.findUnique.mockResolvedValue({ id: 'p1', deletedAt: null });
    const getWishlist = jest.spyOn(service, 'getWishlist').mockResolvedValue({ id: 'w1' } as any);
    await expect(service.addItem('u1', 'p1')).resolves.toEqual({ id: 'w1' });
    expect(prisma.wishlistItem.upsert).toHaveBeenCalled();
    expect(getWishlist).toHaveBeenCalledWith('u1');
  });

  it('rejects adding a missing or deleted property', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.property.findUnique.mockResolvedValue({ id: 'p1', deletedAt: new Date() });
    await expect(service.addItem('u1', 'p1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes an item and rejects a missing wishlist', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    jest.spyOn(service, 'getWishlist').mockResolvedValue({} as any);
    await service.removeItem('u1', 'p1');
    expect(prisma.wishlistItem.deleteMany).toHaveBeenCalledWith({ where: { wishlistId: 'w1', propertyId: 'p1' } });
    prisma.wishlist.findUnique.mockResolvedValue(null);
    await expect(service.removeItem('u1', 'p1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('paginates saved listings and computes rating and location', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.wishlistItem.findMany.mockResolvedValue([{ id: 'i1', createdAt: new Date('2024-01-01'), property: {
      id: 'p1', type: 'STAY', name: 'Cabin', location: 'Town, Province', currency: 'ZMW', images: [],
      stays: [{ rate: 100 }], reviews: [{ rating: 4 }, { rating: 5 }],
    } }]);
    prisma.wishlistItem.count.mockResolvedValue(1);
    await expect(service.getSavedListings('u1', 0, 200)).resolves.toMatchObject({
      data: [{ city: 'Town', province: 'Province', rating: 4.5, reviewCount: 2 }],
      meta: { page: 1, limit: 100, totalPages: 1 },
    });
  });

  it('toggles a saved listing off and on', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.property.findUnique.mockResolvedValue({ id: 'p1', deletedAt: null });
    prisma.wishlistItem.findUnique.mockResolvedValue({ id: 'i1' });
    prisma.wishlistItem.count.mockResolvedValue(0);
    await expect(service.toggleSavedListing('u1', 'p1')).resolves.toEqual({ saved: false, listingId: 'p1', totalSaved: 0 });
    prisma.wishlistItem.findUnique.mockResolvedValue(null);
    prisma.wishlistItem.count.mockResolvedValue(1);
    await expect(service.toggleSavedListing('u1', 'p1')).resolves.toEqual({ saved: true, listingId: 'p1', totalSaved: 1 });
  });

  it('rejects toggling a missing listing and removes saved records idempotently', async () => {
    prisma.wishlist.findUnique.mockResolvedValue(wishlist);
    prisma.property.findUnique.mockResolvedValue(null);
    await expect(service.toggleSavedListing('u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    prisma.wishlist.findUnique.mockResolvedValue(null);
    await expect(service.removeSavedListing('u1', 'p1')).resolves.toMatchObject({ success: true });
    expect(prisma.wishlistItem.deleteMany).not.toHaveBeenCalled();
  });
});
