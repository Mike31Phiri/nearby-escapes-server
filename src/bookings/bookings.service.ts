import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import {
  GuestBookingsGroupedDto,
  GetGuestBookingsQueryDto,
} from './dto/guest-bookings.dto';
import { GuestBookingItemDto } from './dto/guest-bookings.dto';
import { CancelBookingResponseDto } from './dto/cancel-booking.dto';
import { UpdateBookingDetailsDto } from './dto/update-booking-details.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import { BookingStatus, Prisma } from '@prisma/client';
import {
  applyDiscount,
  pickRateRule,
  stayNights,
} from '../listings/pricing.util';
import {
  formatBooking,
  groupBookingsByCategory,
  toGuestBookingItem,
  toGuestPackageBookingItem,
} from './bookings.mapper';
import { BOOKING_PAID_EVENT } from '../outbox/outbox.events';

const BOOKING_REFERENCE_LOCK_KEY = 94721531;
const HOLD_WINDOW_MS = 10 * 60 * 1000;

const BOOKING_RESPONSE_INCLUDE = {
  property: true,
  guest: true,
  payment: true,
  stayBooking: true,
  experienceBooking: true,
  transportBooking: true,
} as const;

@Injectable()
export class BookingsService {
  constructor(private prisma: PrismaService) {}

  private readonly logger = new Logger(BookingsService.name);

  async lockPackageInventory(tx: any, inclusions: any[]) {
    const stayIds = [...new Set(inclusions.filter((item) => item.type === 'STAY' && item.stayId).map((item) => item.stayId))].sort();
    const slotIds = [...new Set(inclusions.filter((item) => item.type === 'EXPERIENCE' && item.experienceSlotId).map((item) => item.experienceSlotId))].sort();
    const transportIds = [...new Set(inclusions.filter((item) => item.type === 'TRANSPORT' && item.transportId).map((item) => item.transportId))].sort();
    if (stayIds.length) await tx.$queryRaw`SELECT "id" FROM "StayInventory" WHERE "stayId" IN (${Prisma.join(stayIds)}) ORDER BY "id" FOR UPDATE`;
    if (slotIds.length) await tx.$queryRaw`SELECT "id" FROM "EscapeSlot" WHERE "id" IN (${Prisma.join(slotIds)}) ORDER BY "id" FOR UPDATE`;
    if (transportIds.length) await tx.$queryRaw`SELECT "id" FROM "TransportInventory" WHERE "transportId" IN (${Prisma.join(transportIds)}) ORDER BY "id" FOR UPDATE`;
  }

  async create(
    userId: string | undefined,
    dto: CreateBookingDto,
    options?: { guestId?: string },
  ) {
    const listingId = dto.propertyId || dto.listingId;
    if (!listingId) {
      throw new BadRequestException('propertyId (or listingId) is required');
    }

    const catalogueInclude = {
      partner: {
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
        },
      },
      stay: { include: { roomTypes: true, rateTypes: true } },
      escape: { include: { slots: true, rateTypes: true } },
      transport: {
        include: { transportType: true, vehicleType: true, rateTypes: true },
      },
    };

    let listing: any = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: catalogueInclude,
    });
    if (!listing) {
      const listingType = dto.listingType
        ? dto.listingType === 'experience'
          ? 'ESCAPE'
          : dto.listingType.toUpperCase()
        : undefined;
      listing = await this.prisma.listing.findFirst({
        where: {
          OR: [{ title: { contains: listingId, mode: 'insensitive' } }],
          ...(listingType ? { type: listingType as any } : {}),
        },
        include: catalogueInclude,
      });
    }

    if (!listing) throw new NotFoundException('Listing not found');

    const hostUserId = listing.partner.userId;

    // The guest creates the booking. The admin rebooking flow passes the
    // guest id. The check uses the active role, so an admin who switched to a
    // guest role can book like any guest.
    if (userId && !options?.guestId) {
      const bookingActor = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (
        bookingActor?.role === 'ADMIN' ||
        bookingActor?.role === 'SUPER_ADMIN'
      ) {
        throw new ForbiddenException(
          'Admins do not create bookings. Use the late payment rebooking flow.',
        );
      }
    }

    let guestUserId = options?.guestId ?? userId;
    let guestUser = guestUserId
      ? await this.prisma.user.findUnique({ where: { id: guestUserId } })
      : null;
    if (!guestUser) {
      const email = (dto.customerEmail || 'guest@nearbyescapes.com')
        .toLowerCase()
        .trim();
      guestUser = await this.prisma.user.findUnique({ where: { email } });
      if (!guestUser) {
        guestUser = await this.prisma.user.create({
          data: {
            email,
            name: dto.customerName || 'Guest User',
            phone: dto.customerPhone || '',
            role: 'GUEST',
            password: '',
          },
        });
      }
      guestUserId = guestUser.id;
    }

    if (hostUserId === guestUserId) {
      throw new BadRequestException('Cannot book your own listing');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + HOLD_WINDOW_MS);
    const idempotencyKey = dto.idempotencyKey?.trim() || null;
    const guests = Math.max(1, Number(dto.guests) || 1);
    const bookingType =
      listing.type === 'ESCAPE' ? 'EXPERIENCE' : listing.type;
    const today = now.toISOString().slice(0, 10);

    const booking = await this.prisma
      .$transaction(async (tx) => {
        // No check comes first. This transaction subtracts the inventory, then
        // writes the booking row with its idempotency key. The unique index on
        // guest id and key decides a retry, and a retry rolls back the
        // subtraction above.
        let amount = 0;
        let stayBookingData: any = null;
        let experienceBookingData: any = null;
        let transportBookingData: any = null;

        if (bookingType === 'STAY') {
          const stay = listing.stay;
          if (!stay) {
            throw new ConflictException('This listing has no room types yet.');
          }
          const checkIn = String(dto.checkIn || '').slice(0, 10);
          const checkOut = String(dto.checkOut || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) {
            throw new BadRequestException(
              'Stay check-in and check-out must be date-only values (YYYY-MM-DD)',
            );
          }
          const nights = stayNights(checkIn, checkOut);
          if (!nights.length) {
            throw new BadRequestException(
              'checkOut date must be after checkIn date',
            );
          }
          if (nights[0] < today) {
            throw new BadRequestException('Check-in must be in the future');
          }
          const roomCandidates = dto.stayId
            ? stay.roomTypes.filter((room: any) => room.id === dto.stayId)
            : stay.roomTypes;
          if (!roomCandidates.length) {
            throw new NotFoundException('Room type not found');
          }

          const fromDate = new Date(`${nights[0]}T00:00:00.000Z`);
          const toDate = new Date(`${checkOut}T00:00:00.000Z`);
          const rows = await tx.stayInventory.findMany({
            where: { stayId: stay.id, date: { gte: fromDate, lt: toDate } },
          });

          let chosen:
            | { room: any; rows: any[]; total: number }
            | null = null;
          for (const room of roomCandidates) {
            if (guests > room.maxGuests) continue;
            const rules = stay.rateTypes.filter(
              (rule: any) => rule.roomTypeId === room.id,
            );
            const nightRows: any[] = [];
            let total = 0;
            let ok = true;
            for (const night of nights) {
              const inv = rows.find(
                (row: any) =>
                  row.roomTypeId === room.id &&
                  row.date.toISOString().slice(0, 10) === night,
              );
              if (!inv) {
                ok = false;
                break;
              }
              const rule = pickRateRule(rules as any, guests, inv.id);
              const base =
                inv.rateOverride ?? rule?.baseRate ?? room.baseRate;
              total += applyDiscount(base, rule as any, guests);
              nightRows.push(inv);
            }
            if (ok) {
              chosen = { room, rows: nightRows, total };
              break;
            }
          }
          if (!chosen) {
            throw new ConflictException(
              'These dates have no room inventory for the guest count.',
            );
          }
          for (const inv of chosen.rows) {
            await tx.stayInventory.update({
              where: { id: inv.id },
              data: { availableUnits: { decrement: 1 } },
            });
          }
          amount = chosen.total;
          stayBookingData = {
            stayId: stay.id,
            stayInventoryId: chosen.rows[0].id,
            checkIn: fromDate,
            checkOut: toDate,
            guests,
            units: 1,
          };
        } else if (bookingType === 'EXPERIENCE') {
          const escape = listing.escape;
          if (!escape) {
            throw new ConflictException('This escape has no slots yet.');
          }
          const date = String(dto.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new BadRequestException(
              'date is required for escape bookings (YYYY-MM-DD)',
            );
          }
          if (date < today) {
            throw new BadRequestException('The escape date must be in the future');
          }
          const slotId = dto.experienceSlotId || dto.experienceId;
          const slots = slotId
            ? escape.slots.filter((slot: any) => slot.id === slotId)
            : escape.slots;
          if (!slots.length) throw new NotFoundException('Slot not found');

          const dayStart = new Date(`${date}T00:00:00.000Z`);
          const invRows = await tx.escapeInventory.findMany({
            where: { escapeId: escape.id, date: dayStart },
          });

          let chosen: { slot: any; inv: any; rate: number } | null = null;
          for (const slot of slots) {
            const inv = invRows.find((row: any) => row.slotId === slot.id);
            if (!inv) continue;
            const rules = escape.rateTypes.filter(
              (rule: any) => rule.slotId === slot.id,
            );
            const rule = pickRateRule(rules as any, guests, inv.id);
            const base = inv.rateOverride ?? rule?.baseRate;
            if (base == null) continue;
            chosen = {
              slot,
              inv,
              rate: applyDiscount(base, rule as any, guests),
            };
            break;
          }
          if (!chosen) {
            throw new ConflictException(
              'This escape has no slot inventory or rate for the date.',
            );
          }
          await tx.escapeInventory.update({
            where: { id: chosen.inv.id },
            data: { availableSpots: { decrement: guests } },
          });
          amount = chosen.rate * guests;
          experienceBookingData = {
            experienceId: escape.id,
            experienceSlotId: chosen.slot.id,
            date: dayStart,
            guests,
            ratePerGuest: chosen.rate,
          };
        } else {
          const transport = listing.transport;
          if (!transport) {
            throw new ConflictException('This transport has no departures yet.');
          }
          let inv: any = null;
          if (dto.transportId) {
            inv = await tx.transportInventory.findUnique({
              where: { id: dto.transportId },
            });
            if (inv && inv.transportId !== transport.id) inv = null;
          }
          if (!inv && dto.date) {
            const when = new Date(dto.date);
            if (Number.isNaN(when.getTime())) {
              throw new BadRequestException('date must be an ISO date');
            }
            const dayStart = new Date(
              `${dto.date.slice(0, 10)}T00:00:00.000Z`,
            );
            const dayEnd = new Date(dayStart.getTime() + 86400000);
            inv = await tx.transportInventory.findFirst({
              where: {
                transportId: transport.id,
                OR: [
                  { departureDatetime: when },
                  { departureDatetime: { gte: dayStart, lt: dayEnd } },
                ],
              },
              orderBy: { departureDatetime: 'asc' },
            });
          }
          if (!inv) throw new NotFoundException('Transport departure not found');
          const rule = pickRateRule(transport.rateTypes as any, guests, inv.id);
          const base = inv.rateOverride ?? rule?.baseRate;
          if (base == null) {
            throw new ConflictException(
              'No rate is set for this transport trip.',
            );
          }
          const unitRate = applyDiscount(base, rule as any, guests);
          await tx.transportInventory.update({
            where: { id: inv.id },
            data: { availableSeats: { decrement: guests } },
          });
          amount = unitRate * guests;
          transportBookingData = {
            transportId: transport.id,
            transportInventoryId: inv.id,
            date: inv.departureDatetime,
            seats: guests,
          };
        }

        await tx.$queryRaw`
          SELECT pg_advisory_xact_lock(${BOOKING_REFERENCE_LOCK_KEY})
        `;
        const year = new Date().getFullYear();
        const count = await tx.booking.count();
        const bookingRef = `NE-${year}-${String(count + 1).padStart(4, '0')}`;

        // The booking row carries the idempotency key. A second row with the
        // same guest id and key cannot be written, so the database rejects it.
        const createdBooking = await tx.booking.create({
          data: {
            bookingRef,
            propertyId: listing.id,
            guestId: guestUserId!,
            hostId: hostUserId,
            type: bookingType as any,
            amount,
            currency: listing.currencyCode,
            expiresAt,
            status: 'PENDING',
            paymentStatus: 'UNPAID',
            customerName: dto.customerName || guestUser?.name || 'Guest',
            customerPhone: dto.customerPhone || guestUser?.phone || '',
            customerEmail: dto.customerEmail || guestUser?.email || null,
            specialRequests: dto.specialRequests || null,
            idempotencyKey,
          },
        });

        if (stayBookingData) {
          await tx.stayBooking.create({
            data: { bookingId: createdBooking.id, ...stayBookingData },
          });
        } else if (experienceBookingData) {
          await tx.experienceBooking.create({
            data: { bookingId: createdBooking.id, ...experienceBookingData },
          });
        } else if (transportBookingData) {
          await tx.transportBooking.create({
            data: { bookingId: createdBooking.id, ...transportBookingData },
          });
        }

        // Soft-write the payment row with the booking in the same transaction.
        // The payment service later updates this one row. A booking never has
        // two payment rows.
        await tx.payment.create({
          data: {
            bookingId: createdBooking.id,
            userId: guestUserId!,
            amount,
            status: 'UNPAID',
          },
        });

        return tx.booking.findUniqueOrThrow({
          where: { id: createdBooking.id },
          include: BOOKING_RESPONSE_INCLUDE,
        });
      })
      .catch(async (err: any) => {
        // A retry hits the unique index. Its transaction rolled back, so its
        // inventory subtraction is undone. Return the booking that won.
        if (
          idempotencyKey &&
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const existing = await this.prisma.booking.findFirst({
            where: { guestId: guestUserId!, idempotencyKey },
            include: BOOKING_RESPONSE_INCLUDE,
          });
          if (existing) {
            if (existing.propertyId !== listing.id) {
              throw new ConflictException(
                'This idempotency key belongs to a booking for another listing.',
              );
            }
            return existing;
          }
        }
        throw err;
      });

    const formatted = formatBooking(booking);
    return {
      success: true,
      bookingId: booking.id,
      ...formatted,
      booking: formatted,
    };
  }
  /**
   * Changes guest details on an open hold. It accepts only a booking that is
   * still PENDING, not past its window, and unchanged since the guest read it.
   * The conditional update is atomic, so a PATCH that races the hold timer
   * either wins before the timer or gets a conflict.
   */
  async updateDetails(
    id: string,
    userId: string | undefined,
    dto: UpdateBookingDetailsDto,
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      select: {
        id: true,
        guestId: true,
        status: true,
        expiresAt: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    // A guest without an account can still send details with the booking id.
    // The email is recorded on the booking and the receipt goes there.
    if (userId && booking.guestId !== userId) {
      throw new ForbiddenException(
        'Only the guest of this booking can change its details',
      );
    }
    if (
      booking.status === 'FAILED' ||
      booking.status === 'CANCELLED' ||
      booking.status === 'EXPIRED'
    ) {
      throw new ConflictException(
        'This booking hold is closed and cannot change',
      );
    }
    if (booking.status !== 'PENDING') {
      throw new ConflictException(
        'Booking details can change only while the hold is pending',
      );
    }
    if (booking.expiresAt && booking.expiresAt <= new Date()) {
      throw new ConflictException(
        'The 10-minute hold has ended. Start a new booking.',
      );
    }

    const data: Prisma.BookingUpdateManyMutationInput = {};
    if (dto.customerName !== undefined) data.customerName = dto.customerName;
    if (dto.customerPhone !== undefined) data.customerPhone = dto.customerPhone;
    if (dto.customerEmail !== undefined) data.customerEmail = dto.customerEmail;
    if (dto.specialRequests !== undefined) {
      data.specialRequests = dto.specialRequests;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Send at least one detail to change');
    }

    const expectedUpdatedAt = dto.expectedUpdatedAt
      ? new Date(dto.expectedUpdatedAt)
      : null;
    if (expectedUpdatedAt && Number.isNaN(expectedUpdatedAt.getTime())) {
      throw new BadRequestException('expectedUpdatedAt must be an ISO date');
    }

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.booking.updateMany({
        where: {
          id,
          ...(userId ? { guestId: userId } : {}),
          status: 'PENDING',
          expiresAt: { gt: new Date() },
          ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
        },
        data,
      });
      if (changed.count !== 1) {
        throw new ConflictException(
          'The booking changed or the hold ended. Reload the booking.',
        );
      }
      const updated = await tx.booking.findUniqueOrThrow({
        where: { id },
        include: BOOKING_RESPONSE_INCLUDE,
      });
      return formatBooking(updated);
    });
  }

  async releaseHold(id: string, userId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guestId !== userId) throw new ForbiddenException();
    if (booking.status !== 'PENDING') {
      throw new BadRequestException('Only pending holds can be released');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id },
        data: { status: 'CANCELLED', expiresAt: null },
      });

      await this.restoreInventoryForBooking(tx, booking);
    });

    return { success: true, message: 'Hold released successfully' };
  }

  async getGuestBookingsGrouped(
    userId: string,
  ): Promise<GuestBookingsGroupedDto> {
    const [bookings, packageBookings] = await Promise.all([
      this.prisma.booking.findMany({
        where: { guestId: userId, deletedAt: null },
        include: {
          property: {
            include: {
              partner: {
                include: {
                  user: { select: { id: true, name: true, phone: true } },
                },
              },
            },
          },
          payment: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.packageBooking.findMany({
        where: { guestId: userId },
        include: {
          package: {
            include: {
              inclusions: {
                orderBy: { sortOrder: 'asc' },
                include: { property: { select: { city: true } } },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const todayStr = new Date().toISOString().slice(0, 10);
    const items = [
      ...bookings.map((booking) => toGuestBookingItem(booking, todayStr)),
      ...packageBookings.map((booking) => toGuestPackageBookingItem(booking, todayStr)),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const grouped = groupBookingsByCategory(items);

    return {
      upcoming: grouped.upcoming,
      active: grouped.active,
      recent: grouped.recent,
      cancelled: grouped.cancelled,
      stats: {
        totalBookingsCount: items.length,
        upcomingCount: grouped.upcoming.length,
        activeCount: grouped.active.length,
        recentCount: grouped.recent.length,
      },
    };
  }

  async getGuestBookings(
    userId: string,
    query: GetGuestBookingsQueryDto,
  ): Promise<GuestBookingItemDto[]> {
    // A guest lists only their own bookings. Never read a guest id from the query.
    const targetUserId = userId;
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const grouped = await this.getGuestBookingsGrouped(targetUserId);

    let list: GuestBookingItemDto[];
    switch (query.category) {
      case 'upcoming':
        list = grouped.upcoming;
        break;
      case 'active':
        list = grouped.active;
        break;
      case 'recent':
        list = grouped.recent;
        break;
      case 'cancelled':
        list = grouped.cancelled;
        break;
      default:
        list = [
          ...grouped.active,
          ...grouped.upcoming,
          ...grouped.recent,
          ...grouped.cancelled,
        ];
    }

    const skip = (page - 1) * limit;
    return list.slice(skip, skip + limit);
  }

  async findOne(id: string, userId: string, userRole: string) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id }, { bookingRef: id }],
        ...(['ADMIN', 'SUPER_ADMIN'].includes(userRole) ? {} : { deletedAt: null }),
      },
      include: {
        property: {
          include: {
            partner: {
              include: {
                user: { select: { id: true, name: true, phone: true } },
              },
            },
          },
        },
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        guest: { select: { name: true, email: true, phone: true } },
        payment: true,
      },
    });
    if (booking) {
      if (
        booking.guestId !== userId &&
        booking.hostId !== userId &&
        userRole !== 'ADMIN' &&
        userRole !== 'SUPER_ADMIN'
      ) {
        throw new ForbiddenException();
      }
      return formatBooking(booking);
    }

    // Package bookings live in their own table. Guests, hosts and admins can
    // read them by id or booking reference through the same route.
    const packageBooking = await this.prisma.packageBooking.findFirst({
      where: { OR: [{ id }, { bookingRef: id }] },
      include: {
        package: {
          include: {
            inclusions: {
              orderBy: { sortOrder: 'asc' },
              include: { property: true },
            },
          },
        },
        guest: { select: { id: true, name: true, email: true, phone: true } },
        payment: true,
        invoice: true,
      },
    });
    if (!packageBooking) throw new NotFoundException('Booking not found');

    const isAdmin = userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
    if (packageBooking.guestId !== userId && !isAdmin) {
      if (userRole !== 'HOST' && userRole !== 'host') {
        throw new ForbiddenException();
      }
      const owned = await this.prisma.booking.findFirst({
        where: { packageBookingId: packageBooking.id, hostId: userId },
        select: { id: true },
      });
      if (!owned) throw new ForbiddenException();
    }
    return this.formatPackageBookingForList(packageBooking);
  }

  async getReceipt(id: string, userId: string, userRole: string) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id }, { bookingRef: id }],
        ...(['ADMIN', 'SUPER_ADMIN'].includes(userRole) ? {} : { deletedAt: null }),
      },
      include: {
        property: { select: { title: true } },
        payment: {
          select: {
            id: true,
            amount: true,
            status: true,
            provider: true,
            providerRef: true,
            receiptUrl: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (
      booking.guestId !== userId &&
      booking.hostId !== userId &&
      userRole !== 'ADMIN' &&
      userRole !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException();
    }
    if (!booking.payment || booking.payment.status !== 'PAID') {
      throw new BadRequestException(
        'A payment receipt is available after the booking is paid',
      );
    }

    return {
      bookingRef: booking.bookingRef,
      propertyName: booking.property.title,
      amount: booking.payment.amount,
      currency: booking.currency,
      status: booking.payment.status.toLowerCase(),
      provider: booking.payment.provider,
      transactionReference: booking.payment.providerRef,
      receiptUrl: booking.payment.receiptUrl,
      paidAt: booking.payment.updatedAt,
      issuedAt: booking.payment.createdAt,
    };
  }

  async findMyBookings(userId: string, role?: string) {
    const where: any = role === 'host'
      ? { hostId: userId, deletedAt: null }
      : { guestId: userId, deletedAt: null };
    const bookings = await this.prisma.booking.findMany({
      where,
      include: {
        property: {
          include: { partner: { select: { businessName: true } } },
        },
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        payment: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const items = bookings.map((booking) => formatBooking(booking));
    if (role === 'host') return items;

    const packageBookings = await this.prisma.packageBooking.findMany({
      where: { guestId: userId },
      include: {
        package: {
          include: {
            inclusions: {
              orderBy: { sortOrder: 'asc' },
              include: { property: true },
            },
          },
        },
        payment: true,
        invoice: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return [
      ...items,
      ...packageBookings.map((booking) => this.formatPackageBookingForList(booking)),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  private formatPackageBookingForList(booking: any) {
    const holdActive =
      booking.status === 'PENDING' &&
      booking.expiresAt &&
      new Date(booking.expiresAt).getTime() > Date.now();
    return {
      id: booking.id,
      bookingRef: booking.bookingRef,
      type: 'package',
      status: booking.status.toLowerCase(),
      amount: booking.amount,
      amountFormatted: `K${(booking.amount / 100).toFixed(2)}`,
      currency: booking.currency,
      paymentStatus:
        booking.payment?.status?.toLowerCase() ||
        booking.paymentStatus.toLowerCase(),
      hold: {
        isHoldActive: Boolean(holdActive),
        expiresAt: booking.expiresAt?.toISOString() || null,
        expiresInSeconds: holdActive
          ? Math.max(
              0,
              Math.floor((booking.expiresAt.getTime() - Date.now()) / 1000),
            )
          : 0,
      },
      package: {
        id: booking.package.id,
        slug: booking.package.slug,
        title: booking.package.title,
        imageUrl: booking.package.imageUrl,
        pricePerGuestNgwee: booking.package.pricePerGuest,
      },
      property: {
        id: booking.package.id,
        name: booking.package.title,
        vertical: 'package',
        location: booking.package.inclusions
          .map((item: any) => item.property?.city)
          .filter(Boolean)
          .join(' · '),
        image: booking.package.imageUrl || null,
      },
      guests: booking.guests,
      dates: { startDate: booking.startDate.toISOString().slice(0, 10) },
      invoice: booking.invoice
        ? {
            invoiceNumber: booking.invoice.invoiceNumber,
            invoiceUrl: booking.invoice.invoiceUrl,
            status: booking.invoice.status,
          }
        : null,
      guest: booking.guest
        ? {
            id: booking.guest.id,
            name: booking.guest.name,
            email: booking.guest.email,
            phone: booking.guest.phone,
          }
        : {
            id: booking.guestId,
            name: booking.customerName,
            email: booking.customerEmail,
            phone: booking.customerPhone,
          },
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
    };
  }

  // ─── Cancel Booking (guest, host, or admin) ────────────────────────────────

  async findAllBookings() {
    const [bookings, packageBookings] = await Promise.all([
      this.prisma.booking.findMany({
        include: {
          property: {
            include: {
              partner: { include: { user: { select: { name: true } } } },
            },
          },
          guest: { select: { id: true, name: true, email: true, phone: true } },
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
          payment: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.packageBooking.findMany({
        include: {
          package: {
            include: {
              inclusions: {
                orderBy: { sortOrder: 'asc' },
                include: { property: true },
              },
            },
          },
          guest: { select: { id: true, name: true, email: true, phone: true } },
          payment: true,
          invoice: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return [
      ...bookings.map((booking) => ({
        ...formatBooking(booking),
        deletedAt: booking.deletedAt,
      })),
      ...packageBookings.map((booking) => this.formatPackageBookingForList(booking)),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async findDeletedBookings() {
    const bookings = await this.prisma.booking.findMany({
      where: { deletedAt: { not: null } },
      include: {
        property: { include: { partner: { include: { user: { select: { name: true } } } } } },
        guest: { select: { id: true, name: true, email: true, phone: true } },
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        payment: true,
      },
      orderBy: { deletedAt: 'desc' },
    });
    return bookings.map((booking) => ({
      ...formatBooking(booking),
      deletedAt: booking.deletedAt,
    }));
  }

  async patchBookingByHost(
    idOrRef: string,
    userId: string,
    dto: UpdateBookingDto,
  ) {
    const booking = await this.prisma.booking.findFirst({
      where: { OR: [{ id: idOrRef }, { bookingRef: idOrRef }] },
      select: { id: true, hostId: true },
    });
    if (booking) {
      if (booking.hostId !== userId) {
        throw new ForbiddenException(
          'You can only edit bookings on your listings',
        );
      }
      return this.patchBookingByAdmin(booking.id, dto);
    }

    const packageBooking = await this.prisma.packageBooking.findFirst({
      where: { OR: [{ id: idOrRef }, { bookingRef: idOrRef }] },
      select: { id: true },
    });
    if (!packageBooking) throw new NotFoundException('Booking not found');
    const owned = await this.prisma.booking.findFirst({
      where: { packageBookingId: packageBooking.id, hostId: userId },
      select: { id: true },
    });
    if (!owned) {
      throw new ForbiddenException('You can only edit bookings on your listings');
    }

    const data: Prisma.PackageBookingUpdateInput = {};
    if (dto.customerName !== undefined) data.customerName = dto.customerName;
    if (dto.customerPhone !== undefined) data.customerPhone = dto.customerPhone;
    if (dto.customerEmail !== undefined) data.customerEmail = dto.customerEmail;
    if (dto.amount !== undefined) data.amount = dto.amount;
    if (!Object.keys(data).length) {
      throw new BadRequestException('Send at least one booking field to update');
    }
    const updated = await this.prisma.packageBooking.update({
      where: { id: packageBooking.id },
      data,
      include: {
        package: {
          include: {
            inclusions: {
              orderBy: { sortOrder: 'asc' },
              include: { property: true },
            },
          },
        },
        guest: { select: { id: true, name: true, email: true, phone: true } },
        payment: true,
        invoice: true,
      },
    });
    return this.formatPackageBookingForList(updated);
  }

  async patchBookingByAdmin(idOrRef: string, dto: UpdateBookingDto) {
    const booking = await this.prisma.booking.findFirst({
      where: { OR: [{ id: idOrRef }, { bookingRef: idOrRef }] },
      select: { id: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    const data: Prisma.BookingUpdateInput = {};
    if (dto.customerName !== undefined) data.customerName = dto.customerName;
    if (dto.customerPhone !== undefined) data.customerPhone = dto.customerPhone;
    if (dto.customerEmail !== undefined) data.customerEmail = dto.customerEmail;
    if (dto.specialRequests !== undefined) data.specialRequests = dto.specialRequests;
    if (dto.amount !== undefined) data.amount = dto.amount;
    if (dto.refundAmount !== undefined) data.refundAmount = dto.refundAmount;
    if (!Object.keys(data).length) {
      throw new BadRequestException('Send at least one booking field to update');
    }
    const updated = await this.prisma.booking.update({
      where: { id: booking.id },
      data,
      include: BOOKING_RESPONSE_INCLUDE,
    });
    return { ...formatBooking(updated), deletedAt: updated.deletedAt };
  }

  async softDeleteBooking(idOrRef: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { OR: [{ id: idOrRef }, { bookingRef: idOrRef }] },
      select: { id: true, deletedAt: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.deletedAt) return { id: booking.id, deletedAt: booking.deletedAt };
    const deletedAt = new Date();
    await this.prisma.booking.update({
      where: { id: booking.id },
      data: { deletedAt },
    });
    return { id: booking.id, deletedAt };
  }

  async rebookExistingBooking(
    bookingId: string,
    paymentId: string,
    adminId: string,
  ) {
      const booking = await this.prisma.booking.findFirst({
        where: {
          OR: [{ id: bookingId }, { bookingRef: bookingId }],
        },
        include: {
          property: { select: { title: true } },
          stayBooking: { include: { stayInventory: true } },
          experienceBooking: true,
          transportBooking: true,
        },
      });
      if (!booking) throw new NotFoundException('Booking not found');
      if (booking.status !== 'FAILED') {
        throw new ConflictException('Only failed bookings can be rebooked');
      }

      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          id: true,
          status: true,
          bookingId: true,
          originalBookingId: true,
          reconciliationStatus: true,
        },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.status !== 'PAID') {
        throw new BadRequestException('Only a successful payment can be rebooked');
      }
      if (
        payment.reconciliationStatus !== 'LATE_UNMATCHED' ||
        payment.bookingId ||
        payment.originalBookingId !== booking.id
      ) {
        throw new ConflictException(
          'This payment is not a late payment for the selected booking',
        );
      }

      const claim = await this.prisma.payment.updateMany({
        where: {
          id: payment.id,
          bookingId: null,
          originalBookingId: booking.id,
          status: 'PAID',
          reconciliationStatus: 'LATE_UNMATCHED',
        },
        data: { reconciliationStatus: 'RECONCILING' },
      });
      if (claim.count !== 1) {
        throw new ConflictException(
          'Another admin is rebooking this payment. Reload it.',
        );
      }

      try {
        await this.prisma.$transaction(async (tx) => {
          if (booking.stayBooking) {
            const sb = booking.stayBooking;
            const nights = stayNights(
              sb.checkIn.toISOString().slice(0, 10),
              sb.checkOut.toISOString().slice(0, 10),
            );
            const rows = await tx.stayInventory.findMany({
              where: {
                stayId: sb.stayId,
                roomTypeId: sb.stayInventory.roomTypeId,
                date: {
                  in: nights.map((night) => new Date(`${night}T00:00:00.000Z`)),
                },
              },
            });
            if (
              rows.length !== nights.length ||
              rows.some((row: any) => row.availableUnits < sb.units)
            ) {
              throw new ConflictException(
                'Inventory is no longer available for these stay dates',
              );
            }
            const held = await tx.stayInventory.updateMany({
              where: {
                id: { in: rows.map((row: any) => row.id) },
                availableUnits: { gte: sb.units },
              },
              data: { availableUnits: { decrement: sb.units } },
            });
            if (held.count !== rows.length) {
              throw new ConflictException(
                'Inventory changed while the stay was being rebooked',
              );
            }
          } else if (booking.experienceBooking) {
            const eb = booking.experienceBooking;
            const inventory = await tx.escapeInventory.findFirst({
              where: {
                escapeId: eb.experienceId,
                slotId: eb.experienceSlotId,
                date: eb.date,
              },
            });
            if (!inventory || inventory.availableSpots < eb.guests) {
              throw new ConflictException(
                'Inventory is no longer available for this escape',
              );
            }
            const held = await tx.escapeInventory.updateMany({
              where: {
                id: inventory.id,
                availableSpots: { gte: eb.guests },
              },
              data: { availableSpots: { decrement: eb.guests } },
            });
            if (held.count !== 1) {
              throw new ConflictException(
                'Inventory changed while the escape was being rebooked',
              );
            }
          } else if (booking.transportBooking) {
            const tb = booking.transportBooking;
            const inventory = await tx.transportInventory.findUnique({
              where: { id: tb.transportInventoryId },
            });
            if (!inventory || inventory.availableSeats < tb.seats) {
              throw new ConflictException(
                'Inventory is no longer available for this transport',
              );
            }
            const held = await tx.transportInventory.updateMany({
              where: {
                id: inventory.id,
                availableSeats: { gte: tb.seats },
              },
              data: { availableSeats: { decrement: tb.seats } },
            });
            if (held.count !== 1) {
              throw new ConflictException(
                'Inventory changed while the transport was being rebooked',
              );
            }
          }

          const confirmed = await tx.booking.updateMany({
            where: { id: booking.id, status: 'FAILED', paymentStatus: 'UNPAID' },
            data: {
              status: 'CONFIRMED',
              paymentStatus: 'PAID',
              expiresAt: null,
              refundAmount: 0,
            },
          });
          if (confirmed.count !== 1) {
            throw new ConflictException(
              'The booking changed while it was being rebooked',
            );
          }

          const linked = await tx.payment.updateMany({
            where: {
              id: payment.id,
              bookingId: null,
              originalBookingId: booking.id,
              reconciliationStatus: 'RECONCILING',
            },
            data: {
              bookingId: booking.id,
              reconciliationStatus: 'RECONCILED',
              reconciledAt: new Date(),
              reconciledBy: adminId,
            },
          });
          if (linked.count !== 1) {
            throw new ConflictException(
              'The payment changed while the booking was rebooked',
            );
          }

          const listingName =
            booking.property?.title || booking.bookingRef;
          await tx.notification.createMany({
            data: [
              {
                userId: booking.guestId,
                type: 'BOOKING_CONFIRMED',
                title: `Booking Confirmed — ${booking.bookingRef}`,
                description: `Your booking at ${listingName} is confirmed. Your receipt is on its way.`,
                actionUrl: `/trips/${booking.bookingRef}`,
                actionLabel: 'View Trip Receipt',
                metadata: { bookingRef: booking.bookingRef },
              },
              {
                userId: booking.hostId,
                type: 'BOOKING_CONFIRMED',
                title: `Booking Confirmed — ${listingName}`,
                description: `Booking ${booking.bookingRef} is confirmed and paid. Your payout follows after checkout.`,
                actionUrl: '/host/bookings',
                actionLabel: 'View Bookings',
                metadata: { bookingRef: booking.bookingRef },
              },
            ],
          });
          await tx.outboxEvent.create({
            data: {
              eventType: BOOKING_PAID_EVENT,
              aggregateId: booking.id,
              payload: { bookingId: booking.id, paymentId: payment.id },
            },
          });
        });
      } catch (err) {
        await this.prisma.payment.updateMany({
          where: {
            id: payment.id,
            bookingId: null,
            reconciliationStatus: 'RECONCILING',
          },
          data: { reconciliationStatus: 'LATE_UNMATCHED' },
        });
        throw err;
      }

      return {
        success: true,
        bookingId: booking.id,
        bookingRef: booking.bookingRef,
        paymentId: payment.id,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
      };
  }

  async cancel(
    idOrBookingRef: string,
    userId: string,
    reason?: string,
  ): Promise<CancelBookingResponseDto> {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: idOrBookingRef }, { bookingRef: idOrBookingRef }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        payment: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    // The actor comes from the signed-in user, never from the request body.
    const actorUser = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    const isAdmin =
      actorUser?.role === 'ADMIN' || actorUser?.role === 'SUPER_ADMIN';
    const cancelledBy: 'guest' | 'host' | 'admin' | null =
      booking.guestId === userId
        ? 'guest'
        : booking.hostId === userId
          ? 'host'
          : isAdmin
            ? 'admin'
            : null;
    if (!cancelledBy) {
      throw new ForbiddenException(
        'Only the guest, the host, or an admin can cancel this booking',
      );
    }

    if (booking.status === 'CANCELLED' || booking.status === 'FAILED') {
      throw new BadRequestException('Booking already closed');
    }
    if (booking.status === 'COMPLETED') {
      throw new BadRequestException('Cannot cancel completed booking');
    }

    const now = new Date();
    const cancellationDate = now.toISOString();
    const trimmedReason = reason?.trim();
    const cancellationNote = trimmedReason
      ? `Cancelled by ${cancelledBy}: ${trimmedReason}`
      : `Cancelled by ${cancelledBy}`;

    const checkInDate =
      booking.stayBooking?.checkIn ||
      booking.experienceBooking?.date ||
      booking.transportBooking?.date;

    let refundAmountNgwee = 0;
    let penaltyFeeNgwee = 0;
    let policy: string;

    if (cancelledBy === 'guest') {
      // Guest cancellation follows the listing cancellation policy.
      policy = 'moderate';
      const daysUntilCheckIn = checkInDate
        ? Math.ceil(
            (new Date(checkInDate).getTime() - now.getTime()) /
              (1000 * 60 * 60 * 24),
          )
        : 0;
      switch (policy) {
        case 'flexible':
          refundAmountNgwee = daysUntilCheckIn >= 1 ? booking.amount : 0;
          break;
        case 'moderate':
          refundAmountNgwee =
            daysUntilCheckIn >= 5
              ? booking.amount
              : Math.round(booking.amount * 0.5);
          break;
        case 'strict':
          refundAmountNgwee = 0;
          break;
      }
    } else {
      // Host or admin cancellation: the guest gets a full refund.
      policy = 'full-refund';
      refundAmountNgwee = booking.amount;
      if (cancelledBy === 'host' && checkInDate) {
        const hoursUntilCheckIn =
          (new Date(checkInDate).getTime() - now.getTime()) / (1000 * 60 * 60);
        if (hoursUntilCheckIn < 48) {
          penaltyFeeNgwee = Math.round(booking.amount * 0.1);
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CANCELLED',
          expiresAt: null,
          refundAmount: refundAmountNgwee,
          ...(refundAmountNgwee > 0 && booking.paymentStatus === 'PAID'
            ? { paymentStatus: 'REFUNDED' }
            : {}),
          specialRequests: booking.specialRequests
            ? `${booking.specialRequests} | ${cancellationNote}`
            : cancellationNote,
        },
        include: {
          property: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
          guest: true,
        },
      });

      await this.restoreInventoryForBooking(tx, upd);
      return upd;
    });

    // The log records who cancelled, the reason, and the money.
    this.logger.log(
      `Booking ${booking.bookingRef} cancelled by ${cancelledBy} (userId=${userId}). Reason: ${trimmedReason || 'none'}. Refund: ${refundAmountNgwee} Ngwee. Penalty: ${penaltyFeeNgwee} Ngwee.`,
    );

    return {
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      status: 'cancelled',
      cancelledBy,
      inventoryReopened: true,
      refundEligible: refundAmountNgwee > 0,
      refundAmount: refundAmountNgwee,
      refundAmountNgwee,
      penaltyFeeNgwee,
      policy,
      cancellationDate,
      message:
        refundAmountNgwee > 0
          ? `Refund of ZMW ${(refundAmountNgwee / 100).toFixed(2)} processed. Amount will reflect in 5-7 business days.`
          : 'No refund applicable based on the cancellation policy.',
    };
  }

  async updateStatus(id: string, userId: string, status: BookingStatus) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: { property: true, payment: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.hostId !== userId) {
      throw new ForbiddenException();
    }
    if (booking.status !== 'PENDING') {
      throw new BadRequestException('Booking already processed');
    }

    const updated = await this.prisma.booking.update({
      where: { id },
      data: {
        status,
        expiresAt: status === 'CONFIRMED' ? null : booking.expiresAt,
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        guest: true,
        payout: true,
      },
    });

    return formatBooking(updated);
  }

  // ─── Host Check-In & Funds Release ──────────────────────────────────────────

  async checkIn(idOrBookingRef: string, userId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: idOrBookingRef }, { bookingRef: idOrBookingRef }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        payout: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (
      booking.hostId !== userId &&
      user?.role !== 'ADMIN' &&
      user?.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the host of this property can perform check-in',
      );
    }

    if (
      booking.status === 'CANCELLED' ||
      booking.status === 'EXPIRED' ||
      booking.status === 'FAILED'
    ) {
      throw new BadRequestException(
        'Cannot check in a cancelled, failed, or expired booking',
      );
    }

    if (booking.stayBooking?.checkedInAt || booking.status === 'CHECKED_IN') {
      throw new BadRequestException('This booking has already been checked in');
    }

    if (booking.status === 'COMPLETED') {
      throw new BadRequestException('This booking has already completed');
    }

    if (booking.paymentStatus !== 'PAID' && booking.status !== 'CONFIRMED') {
      throw new BadRequestException(
        'Booking cannot be checked in until payment is confirmed',
      );
    }

    const checkedInAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (booking.stayBooking) {
        await tx.stayBooking.updateMany({
          where: { bookingId: booking.id, checkedInAt: null },
          data: { checkedInAt },
        });
      }
      await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'CHECKED_IN' },
      });
    });

    return {
      message: 'Check-in completed successfully.',
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      status: 'CHECKED_IN',
      checkedInAt,
    };
  }

  // ─── Host Check-Out & Inventory Reopening ───────────────────────────────────

  async checkOut(idOrBookingRef: string, userId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: idOrBookingRef }, { bookingRef: idOrBookingRef }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (
      booking.hostId !== userId &&
      user?.role !== 'ADMIN' &&
      user?.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the host of this property can perform check-out',
      );
    }

    if (booking.status === 'COMPLETED' || booking.stayBooking?.checkedOutAt) {
      throw new BadRequestException(
        'This booking has already been checked out',
      );
    }

    if (!booking.stayBooking?.checkedInAt && booking.status !== 'CHECKED_IN') {
      throw new BadRequestException(
        'Booking must be checked in before checkout',
      );
    }

    const checkedOutAt = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      if (booking.stayBooking) {
        await tx.stayBooking.update({
          where: { bookingId: booking.id },
          data: { checkedOutAt },
        });
      }

      const upd = await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'COMPLETED' },
        include: {
          property: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
          guest: true,
          payout: true,
        },
      });

      // Restore inventory since the unit is now free after checkout
      await this.restoreInventoryForBooking(tx, upd);
      return upd;
    });

    return {
      message:
        'Check-out completed successfully. Inventory has been reopened and is immediately available.',
      booking: formatBooking(updated),
    };
  }

  // ─── Inventory Restoration & Property Status Sync Helpers ───────────────────

  /**
   * Gives back the catalogue inventory held by a booking. Must run inside the
   * same transaction as the status change.
   */
  private async restoreInventoryForBooking(
    tx: any,
    booking: any,
  ): Promise<void> {
    if (booking.stayBooking) {
      const sb = await tx.stayBooking.findUnique({
        where: { bookingId: booking.id },
        include: { stayInventory: true },
      });
      if (!sb || !sb.stayInventory) return;
      const nights = stayNights(
        sb.checkIn.toISOString().slice(0, 10),
        sb.checkOut.toISOString().slice(0, 10),
      );
      if (!nights.length) return;
      await tx.stayInventory.updateMany({
        where: {
          stayId: sb.stayId,
          roomTypeId: sb.stayInventory.roomTypeId,
          date: { in: nights.map((night) => new Date(`${night}T00:00:00.000Z`)) },
        },
        data: { availableUnits: { increment: sb.units ?? 1 } },
      });
    } else if (booking.experienceBooking) {
      const eb = await tx.experienceBooking.findUnique({
        where: { bookingId: booking.id },
      });
      if (!eb) return;
      await tx.escapeInventory.updateMany({
        where: {
          escapeId: eb.experienceId,
          slotId: eb.experienceSlotId,
          date: eb.date,
        },
        data: { availableSpots: { increment: eb.guests } },
      });
    } else if (booking.transportBooking) {
      const tb = await tx.transportBooking.findUnique({
        where: { bookingId: booking.id },
      });
      if (!tb) return;
      await tx.transportInventory.updateMany({
        where: { id: tb.transportInventoryId },
        data: { availableSeats: { increment: tb.seats } },
      });
    }
  }

  /**
   * Ends one 10-minute hold.
   *
   * The conditional update is the atomic claim: only one caller can move a
   * PENDING, UNPAID booking to FAILED. A payment confirmation that wins first
   * keeps the booking, and this method then restores nothing.
   */
  /**
   * Global safety net for every open booking hold (stay, escape, transport).
   * Runs every minute, finds PENDING UNPAID bookings past their window and
   * calls expireHold for each one. Package child bookings are skipped because
   * the package hold cron in PackagesService expires the whole package.
   */
  @Cron('*/60 * * * * *', { name: 'expire-pending-holds' })
  async handleExpiredHolds() {
    const overdue = await this.prisma.booking.findMany({
      where: {
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        packageBookingId: null,
        expiresAt: { lte: new Date() },
      },
      select: { id: true },
      take: 100,
    });
    for (const booking of overdue) {
      try {
        await this.expireHold(booking.id);
      } catch (err: any) {
        this.logger.error(
          `Hold expiry failed for ${booking.id}: ${err.message}`,
        );
      }
    }
  }

 async expireHold(bookingId: string): Promise<boolean> {
  const now = new Date();

  return this.prisma.$transaction(async (tx) => {
    const transition = await tx.booking.updateMany({
      where: {
        id: bookingId,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        expiresAt: {
          lte: now,
        },
      },
      data: {
        status: 'FAILED',
        expiresAt: null,
      },
    });

    // Booking doesn't exist, isn't eligible, or was already processed.
    if (transition.count === 0) {
      return false;
    }

    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: {
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });

    if (!booking) {
      throw new Error(`Booking ${bookingId} not found after expiration`);
    }

    await this.restoreInventoryForBooking(tx, booking);

    return true;
  });
}
}
