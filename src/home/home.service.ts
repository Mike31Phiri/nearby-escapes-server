import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ListingsService } from '../listings/listings.service';

@Injectable()
export class HomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingsService,
  ) {}

  async getGuestHome(userId: string) {
    const [totalBookings, totalReviews, savedListings, featuredEscapes, featuredStays] =
      await Promise.all([
      this.prisma.booking.count({ where: { guestId: userId } }),
      this.prisma.review.count({ where: { guestId: userId } }),
      this.prisma.wishlistItem.count({ where: { wishlist: { userId: userId } } }),
      this.listings.getFeaturedEscapes(6),
      this.listings.getFeaturedStays(6),
      ]);
    return {
      role: 'guest',
      stats: { totalBookings, totalReviews, savedListings },
      featuredEscapes,
      featuredStays,
    };
  }

  async getAdminHome() {
    const [totalBookings, totalListings, totalDisputes, totalUsers, platformActivity, systemHealth] =
      await Promise.all([
        this.prisma.booking.count(),
        this.prisma.listing.count(),
        this.prisma.dispute.count(),
        this.prisma.user.count({ where: { deletedAt: null } }),
        this.prisma.activityLog.findMany({
          take: 20,
          orderBy: { createdAt: 'desc' },
          include: { actor: { select: { id: true, name: true, email: true, role: true } } },
        }),
        this.checkDatabaseHealth(),
      ]);

    return {
      role: 'admin',
      stats: { totalBookings, totalListings, totalDisputes, totalUsers },
      systemHealth,
      platformActivity,
    };
  }

  async getHostHome(hostId: string) {
    const [totalListings, activeListings, totalBookings, pendingBookings] =
      await Promise.all([
        this.prisma.listing.count({ where: { partner: { userId: hostId } } }),
        this.prisma.listing.count({ where: { partner: { userId: hostId }, status: 'ACTIVE' } }),
        this.prisma.booking.count({ where: { hostId } }),
        this.prisma.booking.count({ where: { hostId, status: 'PENDING' } }),
      ]);
    return {
      role: 'host',
      stats: { totalListings, activeListings, totalBookings, pendingBookings },
    };
  }

  private async checkDatabaseHealth() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'healthy' as const, checkedAt: new Date().toISOString() };
    } catch {
      throw new ServiceUnavailableException('Database health check failed');
    }
  }
}
