import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { applyDiscount, pickRateRule, stayNights } from './pricing.util';
import {
  CreateEscapeRateTypeDto,
  CreateListingDto,
  CreateRoomTypeDto,
  CreateSlotDto,
  CreateStayRateTypeDto,
  CreateTransportRateTypeDto,
  QuoteQueryDto,
  UpdateListingDto,
  UpdateRateTypeDto,
  UpdateRoomTypeDto,
  UpdateSlotDto,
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
  transport: { include: { transportType: true, vehicleType: true, rateTypes: true } },
  _count: { select: { reviews: true, bookings: true } },
} as const;

const CURRENCY = /^[A-Za-z]{3}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function normaliseCurrency(value: string | undefined, fallback = 'ZMW'): string {
  const code = (value || fallback).trim().toUpperCase();
  if (!CURRENCY.test(code)) {
    throw new BadRequestException('currencyCode must be a 3-letter code, for example ZMW.');
  }
  return code;
}

function positiveInt(value: unknown, field: string, min = 0): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new BadRequestException(`${field} must be a whole number of ${min} or more.`);
  }
  return parsed;
}

function optionalRate(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  return positiveInt(value, field, 0);
}

function assertGuestTier(minGuests: number, maxGuests: number) {
  if (minGuests > maxGuests) {
    throw new BadRequestException('minGuests must not be more than maxGuests.');
  }
}

@Injectable()
export class PropertiesService {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Formatting ────────────────────────────────────────────────────────────

  private formatListing(listing: any) {
    const stay = listing.stay
      ? {
          id: listing.stay.id,
          listingId: listing.stay.listingId,
          roomTypes: listing.stay.roomTypes ?? [],
          rateTypes: listing.stay.rateTypes ?? [],
          ...(listing.stay.inventory ? { inventory: listing.stay.inventory } : {}),
        }
      : null;
    const escape = listing.escape
      ? {
          id: listing.escape.id,
          listingId: listing.escape.listingId,
          slots: listing.escape.slots ?? [],
          rateTypes: listing.escape.rateTypes ?? [],
          ...(listing.escape.inventory ? { inventory: listing.escape.inventory } : {}),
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
          ...(listing.transport.inventory ? { inventory: listing.transport.inventory } : {}),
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

  // ─── Ownership helpers ─────────────────────────────────────────────────────

  private async ownedListing(id: string, user: { id: string; role?: string }) {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: { partner: true },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (!isAdmin && listing.partner.userId !== user.id) {
      throw new ForbiddenException('Only the partner that owns this listing can change it.');
    }
    return listing;
  }

  private async ensurePartner(
    user: { id: string; name?: string | null; email?: string | null; phone?: string | null },
    dto: CreateListingDto,
  ) {
    if (dto.partnerId) {
      const partner = await this.prisma.partner.findUnique({ where: { id: dto.partnerId } });
      if (!partner) throw new NotFoundException('Partner not found');
      return partner;
    }
    const existing = await this.prisma.partner.findUnique({ where: { userId: user.id } });
    if (existing) return existing;
    const email = (user.email || '').toLowerCase().trim();
    if (!email) throw new BadRequestException('Your account needs an email to become a partner.');
    const emailTaken = await this.prisma.partner.findUnique({ where: { email } });
    if (emailTaken) {
      throw new ConflictException('Another partner already uses this email.');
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

  private async resolveTransportTypes(dto: NonNullable<CreateListingDto['transport']>) {
    let transportType = dto.transportTypeId
      ? await this.prisma.transportType.findUnique({ where: { id: dto.transportTypeId } })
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
      ? await this.prisma.vehicleType.findUnique({ where: { id: dto.vehicleTypeId } })
      : null;
    if (vehicleType && vehicleType.transportTypeId !== transportType.id) {
      throw new BadRequestException('The vehicle type does not belong to the transport type.');
    }
    if (!vehicleType) {
      const name = dto.vehicleTypeName?.trim() || transportType.name;
      vehicleType = await this.prisma.vehicleType.upsert({
        where: { transportTypeId_name: { transportTypeId: transportType.id, name } },
        update: {},
        create: {
          transportTypeId: transportType.id,
          name,
          seatCapacity: positiveInt(dto.seatCapacity ?? 1, 'seatCapacity', 1),
        },
      });
    }
    return { transportType, vehicleType };
  }

  // ─── Listing read ──────────────────────────────────────────────────────────

  async list(query: { type?: string; city?: string; partnerId?: string }) {
    const listings = await this.prisma.listing.findMany({
      where: {
        status: 'ACTIVE',
        ...(query.type ? { type: query.type as any } : {}),
        ...(query.city ? { city: { equals: query.city, mode: 'insensitive' } } : {}),
        ...(query.partnerId ? { partnerId: query.partnerId } : {}),
      },
      include: LISTING_LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return listings.map((listing) => this.formatListing(listing));
  }

  async findOne(id: string) {
    const listing = await this.prisma.listing.findFirst({
      where: { OR: [{ id }, { title: { equals: id, mode: 'insensitive' } }] },
      include: LISTING_INCLUDE,
    });
    if (!listing) throw new NotFoundException('Listing not found');
    return this.formatListing(listing);
  }

  async myListings(user: { id: string }, status?: string) {
    const partner = await this.prisma.partner.findUnique({ where: { userId: user.id } });
    if (!partner) return [];
    return this.listingsForPartner(partner.id, status);
  }

  async findDrafts(user: { id: string }) {
    return this.myListings(user, 'DRAFT');
  }

  private async listingsForPartner(partnerId: string, status?: string) {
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

  async findByHost(hostId: string) {
    const partner = await this.prisma.partner.findFirst({
      where: { OR: [{ userId: hostId }, { id: hostId }] },
    });
    if (!partner) return [];
    return this.listingsForPartner(partner.id, 'ACTIVE');
  }

  // ─── Listing write ─────────────────────────────────────────────────────────

  async create(user: any, dto: CreateListingDto) {
    const partner = await this.ensurePartner(user, dto);
    const currencyCode = normaliseCurrency(dto.currencyCode, 'ZMW');
    const status = (dto.status || 'DRAFT').toUpperCase();
    const type = dto.type.toUpperCase();

    const data: any = {
      partnerId: partner.id,
      type,
      title: dto.title.trim(),
      city: dto.city.trim(),
      currencyCode,
      status,
    };

    if (type === 'STAY') {
      const roomTypes = dto.roomTypes ?? [];
      data.stay = {
        create: {
          roomTypes: roomTypes.length
            ? {
                create: roomTypes.map((room) => ({
                  name: room.name.trim(),
                  maxGuests: positiveInt(room.maxGuests, 'maxGuests', 1),
                  currencyCode: normaliseCurrency(room.currencyCode, currencyCode),
                  baseRate: positiveInt(room.baseRate, 'baseRate', 0),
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
                  maxSpots: positiveInt(slot.maxSpots, 'maxSpots', 1),
                })),
              }
            : undefined,
        },
      };
    } else if (type === 'TRANSPORT') {
      if (!dto.transport) {
        throw new BadRequestException('transport details are required for a TRANSPORT listing.');
      }
      const { transportType, vehicleType } = await this.resolveTransportTypes(dto.transport);
      data.transport = {
        create: {
          transportTypeId: transportType.id,
          vehicleTypeId: vehicleType.id,
          originName: dto.transport.originName.trim(),
          destinationName: dto.transport.destinationName.trim(),
        },
      };
    } else {
      throw new BadRequestException('type must be STAY, ESCAPE or TRANSPORT.');
    }

    const listing = await this.prisma.listing.create({
      data,
      include: LISTING_INCLUDE,
    });
    return this.formatListing(listing);
  }

  async update(id: string, user: any, dto: UpdateListingDto) {
    const listing = await this.ownedListing(id, user);
    const data: any = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.city !== undefined) data.city = dto.city.trim();
    if (dto.currencyCode !== undefined) {
      data.currencyCode = normaliseCurrency(dto.currencyCode, listing.currencyCode);
    }
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length) {
        await tx.listing.update({ where: { id }, data });
      }
      if (
        listing.type === 'TRANSPORT' &&
        (dto.originName !== undefined || dto.destinationName !== undefined)
      ) {
        await tx.transport.update({
          where: { listingId: id },
          data: {
            ...(dto.originName !== undefined ? { originName: dto.originName.trim() } : {}),
            ...(dto.destinationName !== undefined ? { destinationName: dto.destinationName.trim() } : {}),
          },
        });
      }
    });
    return this.findOne(id);
  }

  async updateListingStatus(id: string, user: any, status: string) {
    await this.ownedListing(id, user);
    const next = (status || '').toUpperCase();
    if (!['DRAFT', 'ACTIVE', 'PAUSED'].includes(next)) {
      throw new BadRequestException('status must be DRAFT, ACTIVE or PAUSED.');
    }
    const listing = await this.prisma.listing.update({
      where: { id },
      data: { status: next as any },
      include: LISTING_INCLUDE,
    });
    return this.formatListing(listing);
  }

  async remove(id: string, user: any) {
    await this.ownedListing(id, user);
    try {
      await this.prisma.listing.delete({ where: { id } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new ConflictException('This listing has bookings. Pause it instead of deleting it.');
      }
      throw err;
    }
    return { success: true, id };
  }

  // ─── Stay catalogue ────────────────────────────────────────────────────────

  private async stayForListing(listingId: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        stay: {
          include: {
            roomTypes: true,
            inventory: { orderBy: { date: 'asc' as const } },
            rateTypes: { orderBy: { minGuests: 'asc' as const } },
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.type !== 'STAY' || !listing.stay) {
      throw new BadRequestException('This listing is not a STAY listing.');
    }
    return listing.stay;
  }

  async getStay(listingId: string) {
    const stay = await this.stayForListing(listingId);
    return {
      id: stay.id,
      listingId: stay.listingId,
      roomTypes: stay.roomTypes,
      inventory: stay.inventory,
      rateTypes: stay.rateTypes,
    };
  }

  async addRoomType(listingId: string, user: any, dto: CreateRoomTypeDto) {
    const listing = await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    await this.prisma.roomType.create({
      data: {
        stayId: stay.id,
        name: dto.name.trim(),
        maxGuests: positiveInt(dto.maxGuests, 'maxGuests', 1),
        currencyCode: normaliseCurrency(dto.currencyCode, listing.currencyCode),
        baseRate: positiveInt(dto.baseRate, 'baseRate', 0),
      },
    });
    return this.getStay(listingId);
  }

  async updateRoomType(listingId: string, roomTypeId: string, user: any, dto: UpdateRoomTypeDto) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const room = await this.prisma.roomType.findUnique({ where: { id: roomTypeId } });
    if (!room || room.stayId !== stay.id) throw new NotFoundException('Room type not found');
    await this.prisma.roomType.update({
      where: { id: roomTypeId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.maxGuests !== undefined ? { maxGuests: positiveInt(dto.maxGuests, 'maxGuests', 1) } : {}),
        ...(dto.currencyCode !== undefined ? { currencyCode: normaliseCurrency(dto.currencyCode, room.currencyCode) } : {}),
        ...(dto.baseRate !== undefined ? { baseRate: positiveInt(dto.baseRate, 'baseRate', 0) } : {}),
      },
    });
    return this.getStay(listingId);
  }

  async removeRoomType(listingId: string, roomTypeId: string, user: any) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const room = await this.prisma.roomType.findUnique({ where: { id: roomTypeId } });
    if (!room || room.stayId !== stay.id) throw new NotFoundException('Room type not found');
    try {
      await this.prisma.roomType.delete({ where: { id: roomTypeId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new ConflictException('This room type has bookings or inventory in use.');
      }
      throw err;
    }
    return this.getStay(listingId);
  }

  /** Upserts one inventory row for each room type and date. */
  async setStayInventory(listingId: string, user: any, body: any) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const items = Array.isArray(body) ? body : body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Send items: [{ roomTypeId, date, availableUnits, rateOverride? }].');
    }
    const roomIds = new Set(stay.roomTypes.map((room) => room.id));
    const clean = items.map((item: any) => {
      const roomTypeId = String(item?.roomTypeId || '');
      if (!roomIds.has(roomTypeId)) {
        throw new BadRequestException('roomTypeId does not belong to this stay.');
      }
      const date = String(item?.date || '').slice(0, 10);
      if (!DATE_ONLY.test(date)) {
        throw new BadRequestException('date must be YYYY-MM-DD.');
      }
      return {
        roomTypeId,
        date: new Date(`${date}T00:00:00.000Z`),
        availableUnits: positiveInt(item?.availableUnits, 'availableUnits', 0),
        rateOverride: optionalRate(item?.rateOverride, 'rateOverride'),
      };
    });
    await this.prisma.$transaction(
      clean.map((item) =>
        this.prisma.stayInventory.upsert({
          where: { roomTypeId_date: { roomTypeId: item.roomTypeId, date: item.date } },
          update: { availableUnits: item.availableUnits, rateOverride: item.rateOverride },
          create: { stayId: stay.id, ...item },
        }),
      ),
    );
    return this.getStay(listingId);
  }

  async createStayRateType(listingId: string, user: any, dto: CreateStayRateTypeDto) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const room = stay.roomTypes.find((item) => item.id === dto.roomTypeId);
    if (!room) throw new BadRequestException('roomTypeId does not belong to this stay.');
    const minGuests = positiveInt(dto.minGuests, 'minGuests', 1);
    const maxGuests = positiveInt(dto.maxGuests, 'maxGuests', 1);
    assertGuestTier(minGuests, maxGuests);
    if (dto.inventoryId) {
      const inv = await this.prisma.stayInventory.findUnique({ where: { id: dto.inventoryId } });
      if (!inv || inv.roomTypeId !== room.id) {
        throw new BadRequestException('inventoryId does not belong to this room type.');
      }
    }
    await this.prisma.stayRateType.create({
      data: {
        stayId: stay.id,
        roomTypeId: room.id,
        inventoryId: dto.inventoryId || null,
        minGuests,
        maxGuests,
        baseRate: positiveInt(dto.baseRate, 'baseRate', 0),
        qualifyingPeople: dto.qualifyingPeople != null ? positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) : null,
        discountRate: positiveInt(dto.discountRate ?? 0, 'discountRate', 0),
        isPercent: dto.isPercent ?? true,
      },
    });
    return this.getStay(listingId);
  }

  async updateStayRateType(listingId: string, rateTypeId: string, user: any, dto: UpdateRateTypeDto) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const rate = await this.prisma.stayRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.stayId !== stay.id) throw new NotFoundException('Rate type not found');
    const minGuests = dto.minGuests !== undefined ? positiveInt(dto.minGuests, 'minGuests', 1) : rate.minGuests;
    const maxGuests = dto.maxGuests !== undefined ? positiveInt(dto.maxGuests, 'maxGuests', 1) : rate.maxGuests;
    assertGuestTier(minGuests, maxGuests);
    await this.prisma.stayRateType.update({
      where: { id: rateTypeId },
      data: {
        minGuests,
        maxGuests,
        ...(dto.baseRate !== undefined ? { baseRate: positiveInt(dto.baseRate, 'baseRate', 0) } : {}),
        ...(dto.qualifyingPeople !== undefined ? { qualifyingPeople: positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) } : {}),
        ...(dto.discountRate !== undefined ? { discountRate: positiveInt(dto.discountRate, 'discountRate', 0) } : {}),
        ...(dto.isPercent !== undefined ? { isPercent: dto.isPercent } : {}),
      },
    });
    return this.getStay(listingId);
  }

  async removeStayRateType(listingId: string, rateTypeId: string, user: any) {
    await this.ownedListing(listingId, user);
    const stay = await this.stayForListing(listingId);
    const rate = await this.prisma.stayRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.stayId !== stay.id) throw new NotFoundException('Rate type not found');
    await this.prisma.stayRateType.delete({ where: { id: rateTypeId } });
    return this.getStay(listingId);
  }

  // ─── Escape catalogue ──────────────────────────────────────────────────────

  private async escapeForListing(listingId: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        escape: {
          include: {
            slots: true,
            inventory: { orderBy: { date: 'asc' as const } },
            rateTypes: { orderBy: { minGuests: 'asc' as const } },
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.type !== 'ESCAPE' || !listing.escape) {
      throw new BadRequestException('This listing is not an ESCAPE listing.');
    }
    return listing.escape;
  }

  async getEscape(listingId: string) {
    const escape = await this.escapeForListing(listingId);
    return {
      id: escape.id,
      listingId: escape.listingId,
      slots: escape.slots,
      inventory: escape.inventory,
      rateTypes: escape.rateTypes,
    };
  }

  async addSlot(listingId: string, user: any, dto: CreateSlotDto) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    await this.prisma.escapeSlot.create({
      data: {
        escapeId: escape.id,
        startTime: dto.startTime.trim(),
        endTime: dto.endTime.trim(),
        maxSpots: positiveInt(dto.maxSpots, 'maxSpots', 1),
      },
    });
    return this.getEscape(listingId);
  }

  async updateSlot(listingId: string, slotId: string, user: any, dto: UpdateSlotDto) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const slot = await this.prisma.escapeSlot.findUnique({ where: { id: slotId } });
    if (!slot || slot.escapeId !== escape.id) throw new NotFoundException('Slot not found');
    await this.prisma.escapeSlot.update({
      where: { id: slotId },
      data: {
        ...(dto.startTime !== undefined ? { startTime: dto.startTime.trim() } : {}),
        ...(dto.endTime !== undefined ? { endTime: dto.endTime.trim() } : {}),
        ...(dto.maxSpots !== undefined ? { maxSpots: positiveInt(dto.maxSpots, 'maxSpots', 1) } : {}),
      },
    });
    return this.getEscape(listingId);
  }

  async removeSlot(listingId: string, slotId: string, user: any) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const slot = await this.prisma.escapeSlot.findUnique({ where: { id: slotId } });
    if (!slot || slot.escapeId !== escape.id) throw new NotFoundException('Slot not found');
    try {
      await this.prisma.escapeSlot.delete({ where: { id: slotId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new ConflictException('This slot has bookings and cannot be deleted.');
      }
      throw err;
    }
    return this.getEscape(listingId);
  }

  async setEscapeInventory(listingId: string, user: any, body: any) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const items = Array.isArray(body) ? body : body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Send items: [{ slotId, date, availableSpots, rateOverride? }].');
    }
    const slotIds = new Set(escape.slots.map((slot) => slot.id));
    const clean = items.map((item: any) => {
      const slotId = String(item?.slotId || '');
      if (!slotIds.has(slotId)) {
        throw new BadRequestException('slotId does not belong to this escape.');
      }
      const date = String(item?.date || '').slice(0, 10);
      if (!DATE_ONLY.test(date)) {
        throw new BadRequestException('date must be YYYY-MM-DD.');
      }
      return {
        slotId,
        date: new Date(`${date}T00:00:00.000Z`),
        availableSpots: positiveInt(item?.availableSpots, 'availableSpots', 0),
        rateOverride: optionalRate(item?.rateOverride, 'rateOverride'),
      };
    });
    await this.prisma.$transaction(
      clean.map((item) =>
        this.prisma.escapeInventory.upsert({
          where: { slotId_date: { slotId: item.slotId, date: item.date } },
          update: { availableSpots: item.availableSpots, rateOverride: item.rateOverride },
          create: { escapeId: escape.id, ...item },
        }),
      ),
    );
    return this.getEscape(listingId);
  }

  async createEscapeRateType(listingId: string, user: any, dto: CreateEscapeRateTypeDto) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const slot = escape.slots.find((item) => item.id === dto.slotId);
    if (!slot) throw new BadRequestException('slotId does not belong to this escape.');
    const minGuests = positiveInt(dto.minGuests, 'minGuests', 1);
    const maxGuests = positiveInt(dto.maxGuests, 'maxGuests', 1);
    assertGuestTier(minGuests, maxGuests);
    if (dto.inventoryId) {
      const inv = await this.prisma.escapeInventory.findUnique({ where: { id: dto.inventoryId } });
      if (!inv || inv.slotId !== slot.id) {
        throw new BadRequestException('inventoryId does not belong to this slot.');
      }
    }
    await this.prisma.escapeRateType.create({
      data: {
        escapeId: escape.id,
        slotId: slot.id,
        inventoryId: dto.inventoryId || null,
        minGuests,
        maxGuests,
        baseRate: positiveInt(dto.baseRate, 'baseRate', 0),
        qualifyingPeople: dto.qualifyingPeople != null ? positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) : null,
        discountRate: positiveInt(dto.discountRate ?? 0, 'discountRate', 0),
        isPercent: dto.isPercent ?? true,
      },
    });
    return this.getEscape(listingId);
  }

  async updateEscapeRateType(listingId: string, rateTypeId: string, user: any, dto: UpdateRateTypeDto) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const rate = await this.prisma.escapeRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.escapeId !== escape.id) throw new NotFoundException('Rate type not found');
    const minGuests = dto.minGuests !== undefined ? positiveInt(dto.minGuests, 'minGuests', 1) : rate.minGuests;
    const maxGuests = dto.maxGuests !== undefined ? positiveInt(dto.maxGuests, 'maxGuests', 1) : rate.maxGuests;
    assertGuestTier(minGuests, maxGuests);
    await this.prisma.escapeRateType.update({
      where: { id: rateTypeId },
      data: {
        minGuests,
        maxGuests,
        ...(dto.baseRate !== undefined ? { baseRate: positiveInt(dto.baseRate, 'baseRate', 0) } : {}),
        ...(dto.qualifyingPeople !== undefined ? { qualifyingPeople: positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) } : {}),
        ...(dto.discountRate !== undefined ? { discountRate: positiveInt(dto.discountRate, 'discountRate', 0) } : {}),
        ...(dto.isPercent !== undefined ? { isPercent: dto.isPercent } : {}),
      },
    });
    return this.getEscape(listingId);
  }

  async removeEscapeRateType(listingId: string, rateTypeId: string, user: any) {
    await this.ownedListing(listingId, user);
    const escape = await this.escapeForListing(listingId);
    const rate = await this.prisma.escapeRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.escapeId !== escape.id) throw new NotFoundException('Rate type not found');
    await this.prisma.escapeRateType.delete({ where: { id: rateTypeId } });
    return this.getEscape(listingId);
  }

  // ─── Transport catalogue ───────────────────────────────────────────────────

  private async transportForListing(listingId: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        transport: {
          include: {
            transportType: true,
            vehicleType: true,
            inventory: { orderBy: { departureDatetime: 'asc' as const } },
            rateTypes: { orderBy: { minGuests: 'asc' as const } },
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.type !== 'TRANSPORT' || !listing.transport) {
      throw new BadRequestException('This listing is not a TRANSPORT listing.');
    }
    return listing.transport;
  }

  async getTransport(listingId: string) {
    const transport = await this.transportForListing(listingId);
    return {
      id: transport.id,
      listingId: transport.listingId,
      transportType: transport.transportType,
      vehicleType: transport.vehicleType,
      originName: transport.originName,
      destinationName: transport.destinationName,
      inventory: transport.inventory,
      rateTypes: transport.rateTypes,
    };
  }

  async getTransportTypes() {
    return this.prisma.transportType.findMany({
      include: { vehicleTypes: { orderBy: { name: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  async createTransportType(user: any, dto: { name: string }) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('name is required.');
    const existing = await this.prisma.transportType.findUnique({ where: { name } });
    if (existing) throw new ConflictException('This transport type already exists.');
    return this.prisma.transportType.create({ data: { name }, include: { vehicleTypes: true } });
  }

  async addVehicleType(transportTypeId: string, dto: { name: string; seatCapacity: number }) {
    const type = await this.prisma.transportType.findUnique({ where: { id: transportTypeId } });
    if (!type) throw new NotFoundException('Transport type not found');
    return this.prisma.vehicleType.create({
      data: {
        transportTypeId,
        name: dto.name.trim(),
        seatCapacity: positiveInt(dto.seatCapacity, 'seatCapacity', 1),
      },
    });
  }

  async setTransportInventory(listingId: string, user: any, body: any) {
    await this.ownedListing(listingId, user);
    const transport = await this.transportForListing(listingId);
    const items = Array.isArray(body) ? body : body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Send items: [{ departureDatetime, availableSeats, rateOverride? }].');
    }
    const clean = items.map((item: any) => {
      const when = new Date(item?.departureDatetime);
      if (Number.isNaN(when.getTime())) {
        throw new BadRequestException('departureDatetime must be an ISO date.');
      }
      return {
        departureDatetime: when,
        availableSeats: positiveInt(item?.availableSeats, 'availableSeats', 0),
        rateOverride: optionalRate(item?.rateOverride, 'rateOverride'),
      };
    });
    await this.prisma.$transaction(
      clean.map((item) =>
        this.prisma.transportInventory.upsert({
          where: {
            transportId_departureDatetime: {
              transportId: transport.id,
              departureDatetime: item.departureDatetime,
            },
          },
          update: { availableSeats: item.availableSeats, rateOverride: item.rateOverride },
          create: {
            transportId: transport.id,
            transportTypeId: transport.transportTypeId,
            vehicleTypeId: transport.vehicleTypeId,
            ...item,
          },
        }),
      ),
    );
    return this.getTransport(listingId);
  }

  async createTransportRateType(listingId: string, user: any, dto: CreateTransportRateTypeDto) {
    await this.ownedListing(listingId, user);
    const transport = await this.transportForListing(listingId);
    const minGuests = positiveInt(dto.minGuests, 'minGuests', 1);
    const maxGuests = positiveInt(dto.maxGuests, 'maxGuests', 1);
    assertGuestTier(minGuests, maxGuests);
    if (dto.inventoryId) {
      const inv = await this.prisma.transportInventory.findUnique({ where: { id: dto.inventoryId } });
      if (!inv || inv.transportId !== transport.id) {
        throw new BadRequestException('inventoryId does not belong to this transport.');
      }
    }
    await this.prisma.transportRateType.create({
      data: {
        transportId: transport.id,
        transportTypeId: transport.transportTypeId,
        vehicleTypeId: transport.vehicleTypeId,
        inventoryId: dto.inventoryId || null,
        minGuests,
        maxGuests,
        baseRate: positiveInt(dto.baseRate, 'baseRate', 0),
        qualifyingPeople: dto.qualifyingPeople != null ? positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) : null,
        discountRate: positiveInt(dto.discountRate ?? 0, 'discountRate', 0),
        isPercent: dto.isPercent ?? true,
      },
    });
    return this.getTransport(listingId);
  }

  async updateTransportRateType(listingId: string, rateTypeId: string, user: any, dto: UpdateRateTypeDto) {
    await this.ownedListing(listingId, user);
    const transport = await this.transportForListing(listingId);
    const rate = await this.prisma.transportRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.transportId !== transport.id) throw new NotFoundException('Rate type not found');
    const minGuests = dto.minGuests !== undefined ? positiveInt(dto.minGuests, 'minGuests', 1) : rate.minGuests;
    const maxGuests = dto.maxGuests !== undefined ? positiveInt(dto.maxGuests, 'maxGuests', 1) : rate.maxGuests;
    assertGuestTier(minGuests, maxGuests);
    await this.prisma.transportRateType.update({
      where: { id: rateTypeId },
      data: {
        minGuests,
        maxGuests,
        ...(dto.baseRate !== undefined ? { baseRate: positiveInt(dto.baseRate, 'baseRate', 0) } : {}),
        ...(dto.qualifyingPeople !== undefined ? { qualifyingPeople: positiveInt(dto.qualifyingPeople, 'qualifyingPeople', 1) } : {}),
        ...(dto.discountRate !== undefined ? { discountRate: positiveInt(dto.discountRate, 'discountRate', 0) } : {}),
        ...(dto.isPercent !== undefined ? { isPercent: dto.isPercent } : {}),
      },
    });
    return this.getTransport(listingId);
  }

  async removeTransportRateType(listingId: string, rateTypeId: string, user: any) {
    await this.ownedListing(listingId, user);
    const transport = await this.transportForListing(listingId);
    const rate = await this.prisma.transportRateType.findUnique({ where: { id: rateTypeId } });
    if (!rate || rate.transportId !== transport.id) throw new NotFoundException('Rate type not found');
    await this.prisma.transportRateType.delete({ where: { id: rateTypeId } });
    return this.getTransport(listingId);
  }

  // ─── Quote: price and check availability ───────────────────────────────────

  async quote(listingId: string, q: QuoteQueryDto) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: LISTING_INCLUDE,
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status !== 'ACTIVE') {
      throw new BadRequestException('This listing is not active.');
    }
    const guests = positiveInt(q.guests ?? 1, 'guests', 1);
    const units = positiveInt(q.units ?? 1, 'units', 1);

    if (listing.type === 'STAY') {
      const checkIn = String(q.checkIn || '').slice(0, 10);
      const checkOut = String(q.checkOut || '').slice(0, 10);
      if (!DATE_ONLY.test(checkIn) || !DATE_ONLY.test(checkOut)) {
        throw new BadRequestException('checkIn and checkOut must be YYYY-MM-DD dates.');
      }
      const nights = stayNights(checkIn, checkOut);
      if (!nights.length) {
        throw new BadRequestException('checkOut must be after checkIn.');
      }
      const stay = listing.stay;
      if (!stay) throw new BadRequestException('This stay has no room types yet.');
      const rooms = q.roomTypeId
        ? stay.roomTypes.filter((room) => room.id === q.roomTypeId)
        : stay.roomTypes;
      if (!rooms.length) throw new NotFoundException('Room type not found');
      const inventory = stay.inventory.filter(
        (inv) =>
          rooms.some((room) => room.id === inv.roomTypeId) &&
          nights.includes(inv.date.toISOString().slice(0, 10)),
      );
      const options: any[] = [];
      for (const room of rooms) {
        if (guests > room.maxGuests) continue;
        let total = 0;
        let ok = true;
        const rules = stay.rateTypes.filter((rate) => rate.roomTypeId === room.id);
        for (const night of nights) {
          const inv = inventory.find(
            (row) =>
              row.roomTypeId === room.id && row.date.toISOString().slice(0, 10) === night,
          );
          if (!inv || inv.availableUnits < units) {
            ok = false;
            break;
          }
          const rule = pickRateRule(rules, guests, inv.id);
          const base = inv.rateOverride ?? rule?.baseRate ?? room.baseRate;
          total += applyDiscount(base, rule, guests) * units;
        }
        if (ok) {
          options.push({
            roomTypeId: room.id,
            name: room.name,
            maxGuests: room.maxGuests,
            units,
            nights: nights.length,
            total,
            currency: room.currencyCode || listing.currencyCode,
          });
        }
      }
      options.sort((a, b) => a.total - b.total);
      return {
        available: options.length > 0,
        listingId: listing.id,
        type: 'stay',
        checkIn,
        checkOut,
        nights: nights.length,
        guests,
        units,
        currency: listing.currencyCode,
        total: options[0]?.total ?? null,
        options,
        ...(options.length ? {} : { reason: 'No room has enough units for these dates and guests.' }),
      };
    }

    if (listing.type === 'ESCAPE') {
      const date = String(q.date || '').slice(0, 10);
      if (!DATE_ONLY.test(date)) {
        throw new BadRequestException('date must be YYYY-MM-DD.');
      }
      const escape = listing.escape;
      if (!escape) throw new BadRequestException('This escape has no slots yet.');
      const slots = q.slotId
        ? escape.slots.filter((slot) => slot.id === q.slotId)
        : escape.slots;
      if (!slots.length) throw new NotFoundException('Slot not found');
      for (const slot of slots) {
        const inv = escape.inventory.find(
          (row) =>
            row.slotId === slot.id && row.date.toISOString().slice(0, 10) === date,
        );
        if (!inv || inv.availableSpots < guests) continue;
        const rules = escape.rateTypes.filter((rate) => rate.slotId === slot.id);
        const rule = pickRateRule(rules, guests, inv.id);
        const base = inv.rateOverride ?? rule?.baseRate;
        if (base == null) {
          throw new BadRequestException('No rate is set for this escape slot.');
        }
        const unitRate = applyDiscount(base, rule, guests);
        return {
          available: true,
          listingId: listing.id,
          type: 'escape',
          date,
          slotId: slot.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          guests,
          unitRate,
          total: unitRate * guests,
          currency: listing.currencyCode,
        };
      }
      return {
        available: false,
        listingId: listing.id,
        type: 'escape',
        date,
        guests,
        currency: listing.currencyCode,
        total: null,
        reason: 'No slot has enough spots for this date and guest count.',
      };
    }

    const transport = listing.transport;
    if (!transport) throw new BadRequestException('This transport has no details yet.');
    const inv = q.inventoryId
      ? transport.inventory.find((row) => row.id === q.inventoryId)
      : q.departureDatetime
        ? transport.inventory.find(
            (row) =>
              row.departureDatetime.getTime() ===
              new Date(q.departureDatetime as string).getTime(),
          )
        : undefined;
    if (!inv) throw new NotFoundException('Transport departure not found');
    if (inv.availableSeats < guests) {
      return {
        available: false,
        listingId: listing.id,
        type: 'transport',
        inventoryId: inv.id,
        departureDatetime: inv.departureDatetime,
        guests,
        currency: listing.currencyCode,
        total: null,
        reason: 'This trip does not have enough seats.',
      };
    }
    const rule = pickRateRule(transport.rateTypes, guests, inv.id);
    const base = inv.rateOverride ?? rule?.baseRate;
    if (base == null) {
      throw new BadRequestException('No rate is set for this transport trip.');
    }
    const unitRate = applyDiscount(base, rule, guests);
    return {
      available: true,
      listingId: listing.id,
      type: 'transport',
      inventoryId: inv.id,
      departureDatetime: inv.departureDatetime,
      originName: transport.originName,
      destinationName: transport.destinationName,
      guests,
      unitRate,
      total: unitRate * guests,
      currency: listing.currencyCode,
    };
  }
}
