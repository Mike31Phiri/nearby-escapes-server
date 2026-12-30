import {
  Injectable,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, ListingType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SearchDTO } from './dto/search.dto';

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(data: SearchDTO) {
    const {
      type,
      text,
      filters = {},
      page = 1,
      limit = 20,
    } = data;

    if (!Object.values(ListingType).includes(type)) {
      throw new BadRequestException('Valid listing type is required');
    }

    if (!text?.trim()) {
      throw new BadRequestException('Search text is required');
    }

    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

    const where: Prisma.ListingWhereInput = {
      status: 'ACTIVE',
      type,

      ...(filters.city && {
        city: {
          contains: filters.city.trim(),
          mode: 'insensitive',
        },
      }),

      ...(filters.partnerId && {
        partnerId: filters.partnerId,
      }),
    };

    // Type-specific filters
    if (type === ListingType.STAY) {
      const roomTypeConditions: Prisma.RoomTypeWhereInput = {
        ...(filters.guests && {
          maxGuests: {
            gte: filters.guests,
          },
        }),

        ...(filters.roomTypeIds?.length && {
          id: {
            in: filters.roomTypeIds,
          },
        }),

        ...(filters.minPrice !== undefined && {
          baseRate: {
            gte: filters.minPrice,
          },
        }),

        ...(filters.maxPrice !== undefined && {
          baseRate: {
            lte: filters.maxPrice,
          },
        }),
      };

      where.stay = {
        is: {
          roomTypes: {
            some: roomTypeConditions,
          },
        },
      };
    }

    if (type === ListingType.ESCAPE) {
      const slotConditions: Prisma.EscapeSlotWhereInput = {
        ...(filters.guests && {
          maxSpots: {
            gte: filters.guests,
          },
        }),
      };

      where.escape = {
        is: {
          slots: {
            some: slotConditions,
          },
        },
      };
    }

    if (type === ListingType.TRANSPORT) {
      where.transport = {
        is: {
          ...(filters.transportTypeId && {
            transportTypeId: filters.transportTypeId,
          }),
          ...(filters.vehicleTypeId && {
            vehicleTypeId: filters.vehicleTypeId,
          }),
        },
      };
    }

    const [results, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({
        where,
        include: {
          partner: {
            include: {
              user: true,
            },
          },
          stay: {
            include: {
              roomTypes: true,
              rateTypes: true,
            },
          },
          escape: {
            include: {
              slots: true,
              rateTypes: true,
            },
          },
          transport: {
            include: {
              transportType: true,
              vehicleType: true,
              rateTypes: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        skip,
        take,
      }),

      this.prisma.listing.count({ where }),
    ]);

    return {
      data: results,
      meta: {
        total,
        page: Math.max(Number(page) || 1, 1),
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  getTransportTypes() {
    return this.prisma.transportType.findMany({
      include: {
        vehicleTypes: true,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }
}