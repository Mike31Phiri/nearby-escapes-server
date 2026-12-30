import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { ListingType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SearchQueryDto } from './dto/search-query.dto';
import { SearchDTO } from './dto/search.dto';

const LISTING_INCLUDE = {
  partner: { include: { user: true } },
  stay: { include: { roomTypes: true, rateTypes: true } },
  escape: { include: { slots: true, rateTypes: true } },
  transport: {
    include: { transportType: true, vehicleType: true, rateTypes: true },
  },
} as const;

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(data: SearchDTO | SearchQueryDto) {
    if ('text' in data) {
      return this.searchByDto(data);
    }

    return this.searchListings(data);
  }

  private async searchByDto(data: SearchDTO) {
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
        include: LISTING_INCLUDE,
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

  private async searchListings(query: SearchQueryDto) {
    const q = query.q?.trim();
    const city = query.city?.trim();
    const filter: Prisma.ListingWhereInput = {
      status: 'ACTIVE',
      ...(query.type ? { type: query.type as ListingType } : {}),
      ...(query.partnerId ? { partnerId: query.partnerId } : {}),
    };

    if (!q && !city) {
      return this.prisma.listing.findMany({
        where: filter,
        include: LISTING_INCLUDE,
        orderBy: { createdAt: 'desc' },
      });
    }

    const qLike = q ? `%${q}%` : null;
    const cityLike = city ? `%${city}%` : null;
    const textMatch = q
      ? Prisma.sql`AND (
          l."searchVector" @@ plainto_tsquery('simple', ${q})
          OR l.title ILIKE ${qLike}
          OR l.city ILIKE ${qLike}
          OR l.title % ${q}
          OR l.city % ${q}
        )`
      : Prisma.empty;
    const cityMatch = city
      ? Prisma.sql`AND (
          l.city ILIKE ${cityLike}
          OR l.city % ${city}
        )`
      : Prisma.empty;
    const rank = q
      ? Prisma.sql`
          ts_rank(l."searchVector", plainto_tsquery('simple', ${q})) DESC,
          GREATEST(
            similarity(l.title, ${q}),
            similarity(l.city, ${q})
          ) DESC`
      : Prisma.sql`similarity(l.city, ${city}) DESC`;

    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT l.id
        FROM "listings" l
        WHERE l.status = 'ACTIVE'
          ${query.type ? Prisma.sql`AND l.type = ${query.type}::"ListingType"` : Prisma.empty}
          ${query.partnerId ? Prisma.sql`AND l."partnerId" = ${query.partnerId}` : Prisma.empty}
          ${cityMatch}
          ${textMatch}
        ORDER BY
          ${rank},
          l."createdAt" DESC
        LIMIT 100
      `,
    );

    if (!ranked.length) return [];

    const listings = await this.prisma.listing.findMany({
      where: { id: { in: ranked.map((row) => row.id) } },
      include: LISTING_INCLUDE,
    });
    const byId = new Map(listings.map((listing) => [listing.id, listing]));
    return ranked
      .map((row) => byId.get(row.id))
      .filter((listing): listing is (typeof listings)[number] =>
        Boolean(listing),
      );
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
