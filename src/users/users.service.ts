import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { CreateAdminUserDto, UpdateAdminUserDto } from './dto/admin-user.dto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async createUser(dto: CreateAdminUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) throw new ConflictException('A user with this email already exists');

    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name,
          email: dto.email,
          password: await bcrypt.hash(dto.password, 10),
          phone: dto.phone || null,
          role: dto.role as any,
          isVerified: true,
          verificationStatus: 'VERIFIED',
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          role: true,
          isVerified: true,
          verificationStatus: true,
          createdAt: true,
        },
      });
      return user;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('A user with this email already exists');
      throw error;
    }
  }

  async updateUser(id: string, dto: UpdateAdminUserDto) {
    const existing = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('User not found');

    const data: Record<string, any> = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.phone !== undefined) data.phone = dto.phone;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.password !== undefined) data.password = await bcrypt.hash(dto.password, 10);
    if (Object.keys(data).length === 0) {
      return this.toAdminUser(existing);
    }

    try {
      const user = await this.prisma.user.update({
        where: { id },
        data,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          role: true,
          isVerified: true,
          verificationStatus: true,
          createdAt: true,
        },
      });
      return this.toAdminUser(user);
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('A user with this email already exists');
      throw error;
    }
  }

  async deleteUser(id: string, actorId: string) {
    if (id === actorId) throw new BadRequestException('You cannot delete your own account here');
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw new NotFoundException('User not found');
    const deletedAt = new Date();
    await this.prisma.user.update({
      where: { id },
      data: { deletedAt, authTokenVersion: { increment: 1 } },
    });
    return { id, deletedAt };
  }

  private toAdminUser(user: any) {
    const safeUser = { ...user };
    delete safeUser.password;
    delete safeUser.resetToken;
    delete safeUser.refreshToken;
    return safeUser;
  }

  async findAll(query: {
    search?: string;
    role?: string;
    sortBy?: string;
    order?: string;
    page?: string;
    limit?: string;
  }) {
    const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || '20', 10) || 20));
    const sortBy = ['role', 'name', 'createdAt'].includes(query.sortBy || '')
      ? query.sortBy!
      : 'role';
    const order = query.order?.toLowerCase() === 'desc' ? 'desc' : 'asc';
    const search = query.search?.trim();
    const validRoles = ['GUEST', 'HOST', 'ADMIN', 'SUPER_ADMIN'];
    const role = query.role?.trim().toUpperCase();
    if (role && !validRoles.includes(role)) {
      throw new BadRequestException(`Invalid role. Expected one of: ${validRoles.join(', ')}`);
    }

    const where: Record<string, any> = { deletedAt: null };
    if (role) where.role = role;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ [sortBy]: order }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          role: true,
          isVerified: true,
          verificationStatus: true,
          createdAt: true,
        },
      }).then((rows) => rows.map((user) => ({
        ...user,
        role: user.role,
      }))),
      this.prisma.user.count({ where }),
    ]);

    return {
      users,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      filters: { search: search || null, role: role || null, sortBy, order },
    };
  }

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
