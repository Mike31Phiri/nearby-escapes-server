import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class HomeService {
  constructor(private readonly prisma: PrismaService) {}

  async getHome(user: { id: string; role: string }) {
    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
      return this.getAdminHome();
    }
    if (user.role === 'HOST') return this.getPartnerHome(user.id);

    const [totalBookings, totalReviews, savedListings] = await Promise.all([
      this.prisma.booking.count({ where: { guestId: user.id } }),
      this.prisma.review.count({ where: { guestId: user.id } }),
      this.prisma.wishlistItem.count({ where: { wishlist: { userId: user.id } } }),
    ]);
    return { role: 'customer', stats: { totalBookings, totalReviews, savedListings } };
  }

  async getAdminHome() {
    const [totalBookings, totalListings, totalDisputes, totalUsers, platformActivity, systemHealth] =
      await Promise.all([
        this.prisma.booking.count(),
        this.prisma.property.count({ where: { deletedAt: null } }),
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

  async getPartnerHome(hostId: string) {
    const [totalListings, activeListings, totalBookings, pendingBookings] =
      await Promise.all([
        this.prisma.property.count({ where: { hostId, deletedAt: null } }),
        this.prisma.property.count({ where: { hostId, deletedAt: null, status: 'ACTIVE' } }),
        this.prisma.booking.count({ where: { hostId } }),
        this.prisma.booking.count({ where: { hostId, status: 'PENDING' } }),
      ]);
    return {
      role: 'partner',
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
