import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const LISTING_WISHLIST_INCLUDE = {
  partner: { select: { businessName: true } },
  stay: { include: { roomTypes: true } },
  escape: { include: { slots: true, rateTypes: true } },
  transport: { include: { transportType: true, vehicleType: true, rateTypes: true } },
  _count: { select: { reviews: true } },
} as const;

@Injectable()
export class WishlistService {
  constructor(private prisma: PrismaService) {}

  private formatListing(p: any) {
    const prices: number[] = [];
    if (p.stay?.roomTypes?.length) {
      prices.push(...p.stay.roomTypes.map((room: any) => room.baseRate));
    }
    if (p.escape?.rateTypes?.length) {
      prices.push(...p.escape.rateTypes.map((rate: any) => rate.baseRate));
    }
    if (p.transport?.rateTypes?.length) {
      prices.push(...p.transport.rateTypes.map((rate: any) => rate.baseRate));
    }
    const price = prices.length ? Math.min(...prices) : 0;
    return {
      id: p.id,
      propertyId: p.id,
      listingId: p.id,
      type: p.type.toLowerCase(),
      title: p.title,
      name: p.title,
      description: '',
      city: p.city,
      location: p.city,
      thumbnailUrl: null,
      price,
      priceFormatted: `${p.currencyCode} ${(price / 100).toFixed(2)}`,
      currency: p.currencyCode,
      reviewCount: p._count?.reviews || 0,
      hostName: p.partner?.businessName || null,
      createdAt: p.createdAt,
    };
  }

  async getWishlist(userId: string) {
    let wishlist: any = await this.prisma.wishlist.findUnique({
      where: { userId },
      include: { items: { include: { property: { include: LISTING_WISHLIST_INCLUDE } } } },
    });
    if (!wishlist) {
      wishlist = await this.prisma.wishlist.create({
        data: { userId },
        include: { items: { include: { property: { include: LISTING_WISHLIST_INCLUDE } } } },
      });
    }
    return {
      id: wishlist.id,
      userId: wishlist.userId,
      items: wishlist.items.map((item: any) => this.formatListing(item.property)),
      createdAt: wishlist.createdAt,
      updatedAt: wishlist.updatedAt,
    };
  }

  async addItem(userId: string, propertyId: string, _type?: string) {
    let wishlist = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) {
      wishlist = await this.prisma.wishlist.create({ data: { userId } });
    }
    const listing = await this.prisma.listing.findUnique({ where: { id: propertyId } });
    if (!listing) throw new NotFoundException('Listing not found');
    await this.prisma.wishlistItem.upsert({
      where: { wishlistId_propertyId: { wishlistId: wishlist.id, propertyId } },
      create: { wishlistId: wishlist.id, propertyId },
      update: {},
    });
    return this.getWishlist(userId);
  }

  async removeItem(userId: string, propertyId: string) {
    const wishlist = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) throw new NotFoundException('Wishlist not found');
    await this.prisma.wishlistItem.deleteMany({ where: { wishlistId: wishlist.id, propertyId } });
    return this.getWishlist(userId);
  }

  async getSavedListings(userId: string, page = 1, limit = 12) {
    let wishlist = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) {
      wishlist = await this.prisma.wishlist.create({ data: { userId } });
    }
    const skip = (Math.max(1, page) - 1) * Math.max(1, limit);
    const [items, total] = await Promise.all([
      this.prisma.wishlistItem.findMany({
        where: { wishlistId: wishlist.id },
        include: { property: { include: LISTING_WISHLIST_INCLUDE } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: Math.max(1, limit),
      }),
      this.prisma.wishlistItem.count({ where: { wishlistId: wishlist.id } }),
    ]);
    return {
      items: items.map((item: any) => this.formatListing(item.property)),
      total,
      page,
      limit,
    };
  }

  async toggleSavedListing(userId: string, listingId: string) {
    let wishlist = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) {
      wishlist = await this.prisma.wishlist.create({ data: { userId } });
    }
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    const existing = await this.prisma.wishlistItem.findUnique({
      where: { wishlistId_propertyId: { wishlistId: wishlist.id, propertyId: listingId } },
    });
    let saved: boolean;
    if (existing) {
      await this.prisma.wishlistItem.delete({ where: { id: existing.id } });
      saved = false;
    } else {
      await this.prisma.wishlistItem.create({
        data: { wishlistId: wishlist.id, propertyId: listingId },
      });
      saved = true;
    }
    const totalSaved = await this.prisma.wishlistItem.count({ where: { wishlistId: wishlist.id } });
    return { listingId, saved, totalSaved };
  }

  async removeSavedListing(userId: string, listingId: string) {
    const wishlist = await this.prisma.wishlist.findUnique({ where: { userId } });
    if (wishlist) {
      await this.prisma.wishlistItem.deleteMany({
        where: { wishlistId: wishlist.id, propertyId: listingId },
      });
    }
    return { listingId, removed: true };
  }
}
