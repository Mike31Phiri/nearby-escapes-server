import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async getProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { bookingsAsGuest: { take: 5, orderBy: { createdAt: 'desc' } } },
    });
    if (!user) throw new NotFoundException('User not found');

    const reviewStats = await this.prisma.review.aggregate({
      where: { guestId: id },
      _count: { id: true },
    });

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatar: user.avatar,
      role: user.role.toLowerCase(),
      joinedAt: user.createdAt,
      stats: {
        totalBookings: user.bookingsAsGuest.length,
        totalReviews: reviewStats._count.id,
        memberSince: user.createdAt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      },
    };
  }

  async getPublicProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        avatar: true,
        role: true,
        verificationStatus: true,
        createdAt: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      createdAt: user.createdAt,
      joinedAt: user.createdAt,
      role: user.role.toLowerCase(),
      businessName: user.name,
      isApproved:
        user.role === 'HOST' && user.verificationStatus === 'VERIFIED',
    };
  }

  async updateProfile(id: string, dto: UpdateUserDto) {
    const data: Record<string, any> = {};

    if (dto.name !== undefined) data.name = dto.name;
    if (dto.phone !== undefined) data.phone = dto.phone;
    if (dto.avatar !== undefined) data.avatar = dto.avatar;

    if (Object.keys(data).length === 0) {
      return this.getProfile(id);
    }

    await this.prisma.user.update({ where: { id }, data });
    return this.getProfile(id);
  }
}
