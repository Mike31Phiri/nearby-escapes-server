import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SearchQueryDto } from './dto/search-query.dto';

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

  async search(query: SearchQueryDto) {
    const q = query.q?.trim();
    const city = query.city?.trim();
    const filter: Prisma.ListingWhereInput = {
      status: 'ACTIVE',
      ...(query.type ? { type: query.type as any } : {}),
      ...(query.partnerId ? { partnerId: query.partnerId } : {}),
    };

    if (!q) {
      return this.prisma.listing.findMany({
        where: {
          ...filter,
          ...(city
            ? { city: { contains: city, mode: 'insensitive' } }
            : {}),
        },
        include: LISTING_INCLUDE,
        orderBy: { createdAt: 'desc' },
      });
    }

    // Full-text match with the generated tsvector, plus a fuzzy pg_trgm
    // fallback for short words and typos. The indexes make both fast.
    const like = `%${q}%`;
    const cityLike = city ? `%${city}%` : null;
    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT l.id
        FROM "listings" l
        WHERE l.status = 'ACTIVE'
          ${query.type ? Prisma.sql`AND l.type = ${query.type}::"ListingType"` : Prisma.empty}
          ${query.partnerId ? Prisma.sql`AND l."partnerId" = ${query.partnerId}` : Prisma.empty}
          ${cityLike ? Prisma.sql`AND l.city ILIKE ${cityLike}` : Prisma.empty}
          AND (
            l."searchVector" @@ plainto_tsquery('simple', ${q})
            OR l.title ILIKE ${like}
            OR l.city ILIKE ${like}
            OR l.title % ${q}
            OR l.city % ${q}
          )
        ORDER BY
          ts_rank(l."searchVector", plainto_tsquery('simple', ${q})) DESC,
          GREATEST(
            similarity(l.title, ${q}),
            similarity(l.city, ${q})
          ) DESC,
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
