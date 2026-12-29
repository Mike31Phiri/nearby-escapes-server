
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateListingDto,
  UpdateListingDto,
} from './dto/catalogue.dto';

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
  stay: {
    include: {
      roomTypes: true,
      inventory: { orderBy: { date: 'asc' as const } },
      rateTypes: { orderBy: { minGuests: 'asc' as const } },
    },
  },
  escape: {
    include: {
      slots: true,
      inventory: { orderBy: { date: 'asc' as const } },
      rateTypes: { orderBy: { minGuests: 'asc' as const } },
    },
  },
  transport: {
    include: {
      transportType: true,
      vehicleType: true,
      inventory: { orderBy: { departureDatetime: 'asc' as const } },
      rateTypes: { orderBy: { minGuests: 'asc' as const } },
    },
  },
  _count: { select: { reviews: true, bookings: true } },
} as const;

const LISTING_LIST_INCLUDE = {
  partner: { select: PARTNER_SELECT },
  stay: { include: { roomTypes: true, rateTypes: true } },
  escape: { include: { slots: true, rateTypes: true } },
  transport: {
    include: {
      transportType: true,
      vehicleType: true,
      rateTypes: true,
    },
  },
  _count: { select: { reviews: true, bookings: true } },
} as const;

const CURRENCY = /^[A-Za-z]{3}$/;

function normaliseCurrency(
  value: string | undefined,
  fallback = 'ZMW',
): string {
  const code = (value || fallback).trim().toUpperCase();

  if (!CURRENCY.test(code)) {
    throw new BadRequestException(
      'currencyCode must be a 3-letter code, for example ZMW.',
    );
  }

  return code;
}

@Injectable()
export class ListingsService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // FORMATTING
  // ============================================================

  private formatListing(listing: any) {
    const stay = listing.stay
      ? {
          id: listing.stay.id,
          listingId: listing.stay.listingId,
          roomTypes: listing.stay.roomTypes ?? [],
          rateTypes: listing.stay.rateTypes ?? [],
          ...(listing.stay.inventory
            ? { inventory: listing.stay.inventory }
            : {}),
        }
      : null;

    const escape = listing.escape
      ? {
          id: listing.escape.id,
          listingId: listing.escape.listingId,
          slots: listing.escape.slots ?? [],
          rateTypes: listing.escape.rateTypes ?? [],
          ...(listing.escape.inventory
            ? { inventory: listing.escape.inventory }
            : {}),
        }
      : null;

    const transport = listing.transport
      ? {
          id: listing.transport.id,
          listingId: listing.transport.listingId,
          transportType: listing.transport.transportType,
          vehicleType: listing.transport.vehicleType,
          originName: listing.transport.originName,
          destinationName: listing.transport.destinationName,
          rateTypes: listing.transport.rateTypes ?? [],
          ...(listing.transport.inventory
            ? { inventory: listing.transport.inventory }
            : {}),
        }
      : null;

    const prices: number[] = [];

    if (stay?.roomTypes?.length) {
      prices.push(...stay.roomTypes.map((room: any) => room.baseRate));
    }

    if (stay?.rateTypes?.length) {
      prices.push(...stay.rateTypes.map((rate: any) => rate.baseRate));
    }

    if (escape?.rateTypes?.length) {
      prices.push(...escape.rateTypes.map((rate: any) => rate.baseRate));
    }

    if (transport?.rateTypes?.length) {
      prices.push(...transport.rateTypes.map((rate: any) => rate.baseRate));
    }

    const startingPrice = prices.length ? Math.min(...prices) : 0;

    return {
      id: listing.id,
      listingId: listing.id,
      partnerId: listing.partnerId,
      partner: listing.partner,
      type: listing.type.toLowerCase(),
      title: listing.title,
      name: listing.title,
      city: listing.city,
      location: listing.city,
      currencyCode: listing.currencyCode,
      currency: listing.currencyCode,
      status: listing.status,
      isDraft: listing.status === 'DRAFT',
      createdAt: listing.createdAt,
      price: startingPrice,
      priceFormatted: `${listing.currencyCode} ${(startingPrice / 100).toFixed(2)}`,
      reviewCount: listing._count?.reviews ?? 0,
      bookingCount: listing._count?.bookings ?? 0,
      stay,
      escape,
      transport,
    };
  }

  // ============================================================
  // OWNERSHIP AND PARTNER HELPERS
  // ============================================================

  private async ownedListing(id: string, user: { id: string }) {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: { partner: true },
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    if (listing.partner.userId !== user.id) {
      throw new ForbiddenException(
        'You can only manage your own listings.',
      );
    }

    return listing;
  }

  private async ensurePartner(
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      phone?: string | null;
    },
    dto: CreateListingDto,
  ) {
    const existing = await this.prisma.partner.findUnique({
      where: { userId: user.id },
    });

    if (existing) return existing;

    const email = (user.email || '').toLowerCase().trim();

    if (!email) {
      throw new BadRequestException(
        'Your account needs an email to become a partner.',
      );
    }

    const emailTaken = await this.prisma.partner.findUnique({
      where: { email },
    });

    if (emailTaken) {
      throw new ConflictException(
        'Another partner already uses this email.',
      );
    }

    return this.prisma.partner.create({
      data: {
        userId: user.id,
        businessName: dto.businessName?.trim() || user.name || email,
        email,
        phone: user.phone ?? null,
      },
    });
  }

  // ============================================================
  // PUBLIC LISTING READS
  // ============================================================

  async getFeaturedEscapes(limit = 6) {
    return this.getPublishedListings('ESCAPE', limit);
  }

  async getFeaturedStays(limit = 6) {
    return this.getPublishedListings('STAY', limit);
  }

  private async getPublishedListings(
    type: 'ESCAPE' | 'STAY',
    limit: number,
  ) {
    const listings = await this.prisma.listing.findMany({
      where: {
        status: 'ACTIVE',
        type,
      },
      include: LISTING_LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 20),
    });

    return listings.map((listing) => this.formatListing(listing));
  }

  async findPublishedById(id: string) {
    const listing = await this.prisma.listing.findFirst({
      where: {
        id,
        status: 'ACTIVE',
      },
      include: LISTING_INCLUDE,
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    return this.formatListing(listing);
  }

  // ============================================================
  // HOST LISTING READS
  // ============================================================

  async myListings(user: { id: string }, status?: string) {
    const partner = await this.prisma.partner.findUnique({
      where: { userId: user.id },
    });

    if (!partner) return [];

    return this.listingsForPartner(partner.id, status);
  }

  async findMyListing(id: string, user: { id: string }) {
    await this.ownedListing(id, user);

    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: LISTING_INCLUDE,
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    return this.formatListing(listing);
  }

  private async listingsForPartner(
    partnerId: string,
    status?: string,
  ) {
    const listings = await this.prisma.listing.findMany({
      where: {
        partnerId,
        ...(status ? { status: status as any } : {}),
      },
      include: LISTING_LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return listings.map((listing) => this.formatListing(listing));
  }

  // ============================================================
  // HOST LISTING CREATION
  // ============================================================

  async create(
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      phone?: string | null;
    },
    dto: CreateListingDto,
  ) {
    const partner = await this.ensurePartner(user, dto);

    const currencyCode = normaliseCurrency(dto.currencyCode);
    const type = dto.type.toUpperCase();

    const data: any = {
      partnerId: partner.id,
      type,
      title: dto.title.trim(),
      city: dto.city.trim(),
      currencyCode,
      status: 'DRAFT',
    };

    if (type === 'STAY') {
      const roomTypes = dto.roomTypes ?? [];

      data.stay = {
        create: {
          roomTypes: roomTypes.length
            ? {
                create: roomTypes.map((room) => ({
                  name: room.name.trim(),
                  maxGuests: this.positiveInt(
                    room.maxGuests,
                    'maxGuests',
                    1,
                  ),
                  currencyCode: normaliseCurrency(
                    room.currencyCode,
                    currencyCode,
                  ),
                  baseRate: this.positiveInt(
                    room.baseRate,
                    'baseRate',
                    0,
                  ),
                })),
              }
            : undefined,
        },
      };
    } else if (type === 'ESCAPE') {
      const slots = dto.slots ?? [];

      data.escape = {
        create: {
          slots: slots.length
            ? {
                create: slots.map((slot) => ({
                  startTime: slot.startTime.trim(),
                  endTime: slot.endTime.trim(),
                  maxSpots: this.positiveInt(
                    slot.maxSpots,
                    'maxSpots',
                    1,
                  ),
                })),
              }
            : undefined,
        },
      };
    } else if (type === 'TRANSPORT') {
      if (!dto.transport) {
        throw new BadRequestException(
          'transport details are required for a TRANSPORT listing.',
        );
      }

      const { transportType, vehicleType } =
        await this.resolveTransportTypes(dto.transport);

      data.transport = {
        create: {
          transportTypeId: transportType.id,
          vehicleTypeId: vehicleType.id,
          originName: dto.transport.originName.trim(),
          destinationName: dto.transport.destinationName.trim(),
        },
      };
    } else {
      throw new BadRequestException(
        'type must be STAY, ESCAPE or TRANSPORT.',
      );
    }

    const listing = await this.prisma.listing.create({
      data,
      include: LISTING_INCLUDE,
    });

    return this.formatListing(listing);
  }

  // ============================================================
  // HOST LISTING UPDATES
  // ============================================================

  async update(
    id: string,
    user: { id: string },
    dto: UpdateListingDto,
  ) {
    const listing = await this.ownedListing(id, user);

    const data: any = {};

    if (dto.title !== undefined) {
      data.title = dto.title.trim();
    }

    if (dto.city !== undefined) {
      data.city = dto.city.trim();
    }

    if (dto.currencyCode !== undefined) {
      data.currencyCode = normaliseCurrency(
        dto.currencyCode,
        listing.currencyCode,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length) {
        await tx.listing.update({
          where: { id },
          data,
        });
      }

      if (
        listing.type === 'TRANSPORT' &&
        (dto.originName !== undefined ||
          dto.destinationName !== undefined)
      ) {
        await tx.transport.update({
          where: { listingId: id },
          data: {
            ...(dto.originName !== undefined
              ? { originName: dto.originName.trim() }
              : {}),
            ...(dto.destinationName !== undefined
              ? { destinationName: dto.destinationName.trim() }
              : {}),
          },
        });
      }
    });

    return this.findMyListing(id, user);
  }

  async updateMyListingStatus(
    id: string,
    user: { id: string },
    status: string,
  ) {
    const listing = await this.ownedListing(id, user);
    const next = status.toUpperCase();

    if (!['ACTIVE', 'PAUSED'].includes(next)) {
      throw new BadRequestException(
        'Hosts can only pause or resume published listings.',
      );
    }

    if (next === 'ACTIVE' && listing.status === 'DRAFT') {
      throw new ForbiddenException(
        'Only an administrator can publish a draft listing.',
      );
    }

    const updated = await this.prisma.listing.update({
      where: { id },
      data: { status: next as any },
      include: LISTING_INCLUDE,
    });

    return this.formatListing(updated);
  }

  async remove(id: string, user: { id: string }) {
    await this.ownedListing(id, user);

    try {
      await this.prisma.listing.delete({
        where: { id },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        throw new ConflictException(
          'This listing has bookings. Pause it instead of deleting it.',
        );
      }

      throw err;
    }

    return { success: true, id };
  }

  // ============================================================
  // ADMIN LISTING READS
  // ============================================================

  async adminFindAll(query: {
    type?: string;
    status?: string;
    city?: string;
    partnerId?: string;
  }) {
    const listings = await this.prisma.listing.findMany({
      where: {
        ...(query.type
          ? { type: query.type.toUpperCase() as any }
          : {}),
        ...(query.status
          ? { status: query.status.toUpperCase() as any }
          : {}),
        ...(query.city
          ? {
              city: {
                equals: query.city,
                mode: 'insensitive',
              },
            }
          : {}),
        ...(query.partnerId
          ? { partnerId: query.partnerId }
          : {}),
      },
      include: LISTING_LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return listings.map((listing) => this.formatListing(listing));
  }

  async adminFindById(id: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: LISTING_INCLUDE,
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    return this.formatListing(listing);
  }

  // ============================================================
  // ADMIN LISTING STATUS
  // ============================================================

  async adminUpdateListingStatus(id: string, status: string) {
    const next = status.toUpperCase();

    if (!['DRAFT', 'ACTIVE', 'PAUSED'].includes(next)) {
      throw new BadRequestException('Invalid listing status.');
    }

    const listing = await this.prisma.listing.findUnique({
      where: { id },
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    const updated = await this.prisma.listing.update({
      where: { id },
      data: { status: next as any },
      include: LISTING_INCLUDE,
    });

    return this.formatListing(updated);
  }

  // ============================================================
  // SHARED VALIDATION HELPERS
  // ============================================================

  private positiveInt(
    value: unknown,
    field: string,
    min = 0,
  ): number {
    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed < min) {
      throw new BadRequestException(
        `${field} must be a whole number of ${min} or more.`,
      );
    }

    return parsed;
  }

  // ============================================================
  // TRANSPORT TYPE RESOLUTION
  // ============================================================

  private async resolveTransportTypes(
    dto: NonNullable<CreateListingDto['transport']>,
  ) {
    let transportType = dto.transportTypeId
      ? await this.prisma.transportType.findUnique({
          where: { id: dto.transportTypeId },
        })
      : null;

    if (!transportType) {
      const name = dto.transportTypeName?.trim() || 'Bus';

      transportType = await this.prisma.transportType.upsert({
        where: { name },
        update: {},
        create: { name },
      });
    }

    let vehicleType = dto.vehicleTypeId
      ? await this.prisma.vehicleType.findUnique({
          where: { id: dto.vehicleTypeId },
        })
      : null;

    if (
      vehicleType &&
      vehicleType.transportTypeId !== transportType.id
    ) {
      throw new BadRequestException(
        'The vehicle type does not belong to the transport type.',
      );
    }

    if (!vehicleType) {
      const name = dto.vehicleTypeName?.trim() || transportType.name;

      vehicleType = await this.prisma.vehicleType.upsert({
        where: {
          transportTypeId_name: {
            transportTypeId: transportType.id,
            name,
          },
        },
        update: {},
        create: {
          transportTypeId: transportType.id,
          name,
          seatCapacity: this.positiveInt(
            dto.seatCapacity ?? 1,
            'seatCapacity',
            1,
          ),
        },
      });
    }

    return { transportType, vehicleType };
  }
}
