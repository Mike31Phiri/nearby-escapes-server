import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SearchQueryDto } from './dto/search-query.dto';

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: SearchQueryDto) {
    const q = query.q?.trim();
    const city = query.city?.trim();
    return this.prisma.listing.findMany({
      where: {
        status: 'ACTIVE',
        ...(query.type ? { type: query.type as any } : {}),
        ...(query.partnerId ? { partnerId: query.partnerId } : {}),
        ...(city
          ? { city: { contains: city, mode: 'insensitive' } }
          : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { city: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        partner: { include: { user: true } },
        stay: { include: { roomTypes: true, rateTypes: true } },
        escape: { include: { slots: true, rateTypes: true } },
        transport: {
          include: { transportType: true, vehicleType: true, rateTypes: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async discover(query: SearchQueryDto) {
    return this.search(query);
  }

  getTransportTypes() {
    return this.prisma.transportType.findMany({
      include: { vehicleTypes: true },
      orderBy: { name: 'asc' },
    });
  }
}
