import { BadRequestException, Injectable } from '@nestjs/common';
import { ListingType, Prisma } from '@prisma/client';
import { ListingsService } from '../listings/listings.service';
import { PrismaService } from '../prisma/prisma.service';
import { SearchQueryDto } from './dto/search-query.dto';
import { SearchDTO } from './dto/search.dto';

const PARTNER_SELECT = {
  id: true,
  userId: true,
  businessName: true,
  email: true,
  phone: true,
  status: true,
} as const;

const LISTING_INCLUDE = {
  partner: { select: PARTNER_SELECT },
  stay: { include: { roomTypes: true, rateTypes: true } },
  escape: { include: { slots: true, rateTypes: true } },
  transport: {
    include: { transportType: true, vehicleType: true, rateTypes: true },
  },
  _count: { select: { reviews: true, bookings: true } },
} as const;

const PACKAGE_INCLUDE = {
  inclusions: { orderBy: { sortOrder: 'asc' as const }, include: { property: true } },
} as const;

interface DateRange {
  start?: Date;
  end?: Date;
}

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingsService,
  ) {}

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
    if (query.type === 'PACKAGE') return this.searchPackages(query);

    const text = query.q?.trim() || query.to?.trim() || undefined;
    const city = query.city?.trim() || undefined;
    const type = query.type as ListingType | undefined;
    const range = this.dateRange(query);
    const filters = this.listingFilters(query, type, range);

    const baseWhere: Prisma.ListingWhereInput = {
      status: 'ACTIVE',
      ...(type ? { type } : {}),
      ...(query.partnerId ? { partnerId: query.partnerId } : {}),
      ...(filters.length ? { AND: filters } : {}),
    };

    // No text and no city: plain list, newest first.
    if (!text && !city) {
      const listings = await this.prisma.listing.findMany({
        where: baseWhere,
        include: LISTING_INCLUDE,
        orderBy: { createdAt: 'desc' },
      });
      return listings.map((listing) => this.listings.formatListing(listing));
    }

    // Any text or city search uses the generated searchVector (full text)
    // and the pg_trgm GIN indexes (fuzzy and substring match).
    const qLike = text ? `%${text}%` : null;
    const cityLike = city ? `%${city}%` : null;
    const textMatch = text
      ? Prisma.sql`AND (
          l."searchVector" @@ plainto_tsquery('simple', ${text})
          OR l.title ILIKE ${qLike}
          OR l.city ILIKE ${qLike}
          OR l.title % ${text}
          OR l.city % ${text}
          OR EXISTS (
            SELECT 1 FROM "Transport" t
            WHERE t."listingId" = l.id
              AND (
                t."originName" ILIKE ${qLike}
                OR t."destinationName" ILIKE ${qLike}
                OR t."originName" % ${text}
                OR t."destinationName" % ${text}
              )
          )
        )`
      : Prisma.empty;
    const cityMatch = city
      ? Prisma.sql`AND (
          l.city ILIKE ${cityLike}
          OR l.city % ${city}
        )`
      : Prisma.empty;
    const rank = text
      ? Prisma.sql`
          ts_rank(l."searchVector", plainto_tsquery('simple', ${text})) DESC,
          GREATEST(
            similarity(l.title, ${text}),
            similarity(l.city, ${text})
          ) DESC`
      : Prisma.sql`similarity(l.city, ${city}) DESC`;

    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT l.id
        FROM "listings" l
        WHERE l.status = 'ACTIVE'
          ${type ? Prisma.sql`AND l.type = ${type}::"ListingType"` : Prisma.empty}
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
      where: { ...baseWhere, id: { in: ranked.map((row) => row.id) } },
      include: LISTING_INCLUDE,
    });
    const byId = new Map(listings.map((listing) => [listing.id, listing]));
    return ranked
      .map((row) => byId.get(row.id))
      .filter((listing): listing is (typeof listings)[number] =>
        Boolean(listing),
      )
      .map((listing) => this.listings.formatListing(listing));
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

  // ─────────────────────────────────────────────
  // STRUCTURED FILTERS
  // ─────────────────────────────────────────────

  private listingFilters(
    query: SearchQueryDto,
    type: ListingType | undefined,
    range: DateRange,
  ): Prisma.ListingWhereInput[] {
    const price = this.priceRange(query);
    const stay = this.stayFilter(query, price, range);
    const escape = this.escapeFilter(query, price, range);
    const transport = this.transportFilter(query, price, range);

    if (type === 'STAY') return stay ? [{ stay }] : [];
    if (type === 'ESCAPE') return escape ? [{ escape }] : [];
    if (type === 'TRANSPORT') return transport ? [{ transport }] : [];

    // No category: a listing matches if any non-empty type filter matches.
    const or: Prisma.ListingWhereInput[] = [];
    if (stay) or.push({ stay });
    if (escape) or.push({ escape });
    if (transport) or.push({ transport });
    if (or.length === 0) return [];
    return [or.length === 1 ? or[0] : { OR: or }];
  }

  private stayFilter(
    query: SearchQueryDto,
    price: Prisma.IntFilter | undefined,
    range: DateRange,
  ): Prisma.StayWhereInput | null {
    const stay: Prisma.StayWhereInput = {};
    const room: Prisma.RoomTypeWhereInput = {};
    if (query.roomType) {
      room.name = { contains: query.roomType, mode: 'insensitive' };
    }
    if (query.guests !== undefined) {
      room.maxGuests = { gte: query.guests };
    }
    if (Object.keys(room).length > 0) {
      stay.roomTypes = { some: room };
    }
    if (price) {
      stay.OR = [
        { roomTypes: { some: { baseRate: price } } },
        { rateTypes: { some: { baseRate: price } } },
      ];
    }
    if (range.start) {
      stay.inventory = {
        some: {
          date: { gte: range.start, ...(range.end ? { lte: range.end } : {}) },
          availableUnits: { gt: 0 },
        },
      };
    }
    return Object.keys(stay).length > 0 ? stay : null;
  }

  private escapeFilter(
    query: SearchQueryDto,
    price: Prisma.IntFilter | undefined,
    range: DateRange,
  ): Prisma.EscapeWhereInput | null {
    const escape: Prisma.EscapeWhereInput = {};
    if (query.guests !== undefined) {
      escape.slots = { some: { maxSpots: { gte: query.guests } } };
    }
    if (price) {
      escape.rateTypes = { some: { baseRate: price } };
    }
    if (range.start) {
      escape.inventory = {
        some: {
          date: { gte: range.start, ...(range.end ? { lte: range.end } : {}) },
          availableSpots: { gt: 0 },
        },
      };
    }
    return Object.keys(escape).length > 0 ? escape : null;
  }

  private transportFilter(
    query: SearchQueryDto,
    price: Prisma.IntFilter | undefined,
    range: DateRange,
  ): Prisma.TransportWhereInput | null {
    const and: Prisma.TransportWhereInput[] = [];
    if (query.origin) {
      and.push({ originName: { contains: query.origin, mode: 'insensitive' } });
    }
    if (query.destination) {
      and.push({
        destinationName: { contains: query.destination, mode: 'insensitive' },
      });
    }
    if (query.transportType) {
      and.push({
        OR: [
          { transportTypeId: query.transportType },
          {
            transportType: {
              name: { equals: query.transportType, mode: 'insensitive' },
            },
          },
        ],
      });
    }
    if (query.vehicleType) {
      and.push({
        OR: [
          { vehicleTypeId: query.vehicleType },
          {
            vehicleType: {
              name: { equals: query.vehicleType, mode: 'insensitive' },
            },
          },
        ],
      });
    }
    if (price) {
      and.push({ rateTypes: { some: { baseRate: price } } });
    }
    if (query.guests !== undefined) {
      and.push({ vehicleType: { seatCapacity: { gte: query.guests } } });
    }
    if (range.start) {
      const end = range.end
        ? new Date(range.end.getTime() + 24 * 60 * 60 * 1000)
        : undefined;
      and.push({
        inventory: {
          some: {
            departureDatetime: {
              gte: range.start,
              ...(end ? { lt: end } : {}),
            },
            availableSeats: {
              gt: 0,
              ...(query.guests !== undefined ? { gte: query.guests } : {}),
            },
          },
        },
      });
    }
    return and.length > 0 ? { AND: and } : null;
  }

  // ─────────────────────────────────────────────
  // PACKAGES
  // ─────────────────────────────────────────────

  private async searchPackages(query: SearchQueryDto) {
    const text = query.q?.trim() || query.to?.trim() || undefined;
    const city = query.city?.trim() || undefined;
    const range = this.dateRange(query);
    const price = this.priceRange(query);
    const and: Prisma.PackageWhereInput[] = [];

    if (city) {
      and.push({
        listing: { city: { contains: city, mode: 'insensitive' } },
      });
    }
    if (price) {
      and.push({ pricePerGuest: price });
    }
    if (query.guests !== undefined) {
      and.push({
        packageTypes: {
          some: {
            inventory: { some: { quantity: { gte: query.guests } } },
          },
        },
      });
    }
    if (range.start) {
      and.push({
        packageTypes: {
          some: {
            inventory: {
              some: {
                OR: [
                  { date: null },
                  {
                    date: {
                      gte: range.start,
                      ...(range.end ? { lte: range.end } : {}),
                    },
                  },
                ],
              },
            },
          },
        },
      });
    }

    // Text search uses the package searchVector (full text) and the pg_trgm
    // indexes on title and description. It also matches the listing title/city.
    let rankedIds: string[] | null = null;
    if (text) {
      const qLike = `%${text}%`;
      const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT p.id
          FROM "Package" p
          WHERE p.status = 'PUBLISHED'
            AND p."deletedAt" IS NULL
            AND (
              p."searchVector" @@ plainto_tsquery('simple', ${text})
              OR p.title ILIKE ${qLike}
              OR p.description ILIKE ${qLike}
              OR p.title % ${text}
              OR p.description % ${text}
              OR EXISTS (
                SELECT 1 FROM "listings" l
                WHERE l.id = p."listingId"
                  AND (
                    l.title ILIKE ${qLike}
                    OR l.city ILIKE ${qLike}
                    OR l.title % ${text}
                    OR l.city % ${text}
                  )
              )
            )
          ORDER BY
            ts_rank(p."searchVector", plainto_tsquery('simple', ${text})) DESC,
            GREATEST(
              similarity(p.title, ${text}),
              similarity(p.description, ${text})
            ) DESC,
            p."publishedAt" DESC NULLS LAST
          LIMIT 100
        `,
      );
      rankedIds = ranked.map((row) => row.id);
      if (!rankedIds.length) return [];
    }

    const packages = await this.prisma.package.findMany({
      where: {
        status: 'PUBLISHED',
        deletedAt: null,
        ...(rankedIds ? { id: { in: rankedIds } } : {}),
        ...(query.partnerId ? { listing: { partnerId: query.partnerId } } : {}),
        ...(and.length ? { AND: and } : {}),
      },
      include: PACKAGE_INCLUDE,
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    });
    const formatted = packages.map((pkg) => this.formatPackage(pkg));
    if (!rankedIds) return formatted;
    const byId = new Map(formatted.map((pkg) => [pkg.id, pkg]));
    return rankedIds
      .map((id) => byId.get(id))
      .filter((pkg): pkg is (typeof formatted)[number] => Boolean(pkg));
  }

  private formatPackage(pkg: any) {
    return {
      id: pkg.id,
      slug: pkg.slug,
      title: pkg.title,
      description: pkg.description,
      overview: pkg.overview,
      imageUrl: pkg.imageUrl,
      pricePerGuestNgwee: pkg.pricePerGuest,
      currency: pkg.currency,
      publishedAt: pkg.publishedAt,
      inclusions: (pkg.inclusions || []).map((inclusion: any) => ({
        id: inclusion.id,
        type: inclusion.type.toLowerCase(),
        title: inclusion.title,
        details: inclusion.details,
        dayOffset: inclusion.dayOffset,
        nights: inclusion.nights,
        units: inclusion.type === 'STAY' ? inclusion.units : undefined,
        property: inclusion.property
          ? {
              id: inclusion.property.id,
              name: inclusion.property.title,
              description: '',
              location: inclusion.property.city,
              type: inclusion.property.type.toLowerCase(),
              coverImage: null,
            }
          : null,
      })),
    };
  }

  // ─────────────────────────────────────────────
  // HELPERS
  // ─────────────────────────────────────────────

  private priceRange(query: SearchQueryDto): Prisma.IntFilter | undefined {
    if (query.minPrice === undefined && query.maxPrice === undefined) {
      return undefined;
    }
    const price: Prisma.IntFilter = {};
    if (query.minPrice !== undefined) price.gte = query.minPrice;
    if (query.maxPrice !== undefined) price.lte = query.maxPrice;
    return price;
  }

  private dateRange(query: SearchQueryDto): DateRange {
    const raw = query.dates?.trim() || query.date?.trim();
    if (!raw) return {};
    const parts = raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0 || parts.length > 2) {
      throw new BadRequestException(
        'dates must be YYYY-MM-DD or YYYY-MM-DD,YYYY-MM-DD.',
      );
    }
    const start = this.parseDate(parts[0]);
    const end = parts[1] ? this.parseDate(parts[1]) : undefined;
    if (end && end.getTime() < start.getTime()) {
      throw new BadRequestException(
        'The end date must be on or after the start date.',
      );
    }
    return { start, end };
  }

  private parseDate(value: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException('Invalid date. Use YYYY-MM-DD.');
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid date. Use YYYY-MM-DD.');
    }
    return date;
  }
}
