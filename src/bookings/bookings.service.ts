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
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  BOOKING_CANCELLED_NOTIFICATION_JOB,
  BOOKING_EVENTS_QUEUE,
  BOOKING_CHECKED_IN_NOTIFICATION_JOB,
  BOOKING_CHECKED_OUT_NOTIFICATION_JOB,
  BOOKING_CONFIRMED_NOTIFICATION_JOB,
  BOOKING_CREATED_NOTIFICATION_JOB,
  BOOKING_HOLD_EXPIRED_JOB,
  BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
  BOOKING_STATUS_UPDATED_NOTIFICATION_JOB,
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';
import { CreateBookingDto } from './dto/create-booking.dto';
import {
  GuestBookingsGroupedDto,
  GetGuestBookingsQueryDto,
} from './dto/guest-bookings.dto';
import { GuestBookingItemDto } from './dto/guest-bookings.dto';
import { CancelBookingResponseDto } from './dto/cancel-booking.dto';
import { UpdateBookingDetailsDto } from './dto/update-booking-details.dto';
import { BookingStatus, Prisma } from '@prisma/client';
import {
  applyDiscount,
  pickRateRule,
  stayNights,
} from '../properties/pricing.util';
import {
  formatBooking,
  groupBookingsByCategory,
  toGuestBookingItem,
} from './bookings.mapper';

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
  constructor(
    private prisma: PrismaService,
    @InjectQueue(BOOKING_EVENTS_QUEUE)
    private readonly bookingQueue: Queue,
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private readonly notificationQueue: Queue,
    @InjectQueue(RECEIPT_EVENTS_QUEUE)
    private readonly receiptQueue: Queue,
  ) {}

  private readonly logger = new Logger(BookingsService.name);

  private async enqueueNotification(
    jobName: string,
    data: Record<string, unknown>,
    jobId: string,
  ) {
    try {
      await this.notificationQueue.add(jobName, data, { jobId });
    } catch (err: any) {
      this.logger.warn(`Could not queue ${jobName} (${jobId}): ${err.message}`);
    }
  }

  private async enqueueReceipt(bookingId: string) {
    try {
      await this.receiptQueue.add(
        RECEIPT_GENERATION_JOB,
        { bookingId },
        { jobId: `receipt-${bookingId}` },
      );
    } catch (err: any) {
      this.logger.warn(
        `Could not queue receipt for booking ${bookingId}: ${err.message}`,
      );
    }
  }

  /** Adds the delayed 10-minute hold job. The timer lives in Redis. */
  private async enqueueHoldExpiry(bookingId: string, expiresAt: Date) {
    const delay = Math.max(0, expiresAt.getTime() - Date.now());
    try {
      await this.bookingQueue.add(
        BOOKING_HOLD_EXPIRED_JOB,
        { bookingId },
        {
          jobId: `booking-hold-expiry-${bookingId}`,
          delay,
          removeOnComplete: true,
          removeOnFail: 50,
        },
      );
    } catch (err: any) {
      this.logger.warn(
        `Could not queue hold expiry for booking ${bookingId}: ${err.message}`,
      );
    }
  }

  /** Removes the delayed hold job after the booking is paid or closed. */
  private async cancelHoldExpiry(bookingId: string) {
    try {
      await this.bookingQueue.remove(`booking-hold-expiry-${bookingId}`);
    } catch (err: any) {
      this.logger.warn(
        `Could not remove hold expiry for booking ${bookingId}: ${err.message}`,
      );
    }
  }

  private dateInTimeZone(date: Date, timeZone = 'Africa/Lusaka'): string {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(date)
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  private combineDateAndTimeInZone(
    dateValue: Date | string,
    timeValue: string,
    timeZone = 'Africa/Lusaka',
  ): Date {
    const dateString =
      typeof dateValue === 'string'
        ? dateValue.slice(0, 10)
        : dateValue.toISOString().slice(0, 10);
    const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
    const timeParts = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeValue);
    if (!dateParts || !timeParts) {
      throw new RangeError('Date and time must use YYYY-MM-DD and HH:mm formats');
    }

    const [, year, month, day] = dateParts;
    const [, hour, minute] = timeParts;
    const targetAsUtc = Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
    );
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });

    let timestamp = targetAsUtc;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const parts = Object.fromEntries(
        formatter
          .formatToParts(new Date(timestamp))
          .filter((part) => part.type !== 'literal')
          .map((part) => [part.type, Number(part.value)]),
      );
      const representedAsUtc = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
      );
      timestamp += targetAsUtc - representedAsUtc;
    }
    return new Date(timestamp);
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
          status: 'ACTIVE',
        },
        include: catalogueInclude,
      });
      if (!listing) {
        listing = await this.prisma.listing.findFirst({
          where: { status: 'ACTIVE' },
          include: catalogueInclude,
        });
      }
    }

    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status !== 'ACTIVE') {
      throw new BadRequestException('Listing is not available');
    }

    const hostUserId = listing.partner.userId;

    // A host may create the same booking on behalf of a guest. Their own
    // account must not be recorded as the guest for their listing.
    const bookingActor = userId
      ? await this.prisma.user.findUnique({ where: { id: userId } })
      : null;
    const isHostBookingForGuest =
      bookingActor?.role === 'HOST' && bookingActor.id === hostUserId;
    if (isHostBookingForGuest && !dto.customerEmail?.trim()) {
      throw new BadRequestException(
        'customerEmail is required when a host creates a booking for a guest',
      );
    }

    let guestUserId =
      options?.guestId ?? (isHostBookingForGuest ? undefined : userId);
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

    const isSimulated =
      dto.simulatePayment === true ||
      dto.paymentMethod === 'SIMULATED' ||
      process.env.SIMULATE_PAYMENTS === 'true';
    const status: BookingStatus = isSimulated ? 'CONFIRMED' : 'PENDING';
    const paymentStatus = isSimulated ? 'PAID' : 'UNPAID';
    const finalExpiresAt = isSimulated ? null : expiresAt;
    const guests = Math.max(1, Number(dto.guests) || 1);
    const bookingType =
      listing.type === 'ESCAPE' ? 'EXPERIENCE' : listing.type;
    const today = now.toISOString().slice(0, 10);

    const booking = await this.prisma
      .$transaction(async (tx) => {
        // A retried request must not deduct inventory twice or make a second
        // booking. A match on guest id and idempotency key returns the booking
        // that the first request already holds.
        if (idempotencyKey) {
          const existing = await tx.booking.findFirst({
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
          await tx.$queryRaw`
            SELECT "id" FROM "StayInventory"
            WHERE "stayId" = ${stay.id}
              AND "date" >= ${fromDate} AND "date" < ${toDate}
            ORDER BY "id"
            FOR UPDATE
          `;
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
              if (!inv || inv.availableUnits < 1) {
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
              'These dates have no available room or unit capacity.',
            );
          }
          for (const inv of chosen.rows) {
            const held = await tx.stayInventory.updateMany({
              where: { id: inv.id, availableUnits: { gte: 1 } },
              data: { availableUnits: { decrement: 1 } },
            });
            if (held.count !== 1) {
              throw new ConflictException(
                'These dates were just booked out. Try another date.',
              );
            }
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
          await tx.$queryRaw`
            SELECT "id" FROM "EscapeInventory"
            WHERE "escapeId" = ${escape.id} AND "date" = ${dayStart}
            ORDER BY "id"
            FOR UPDATE
          `;
          const invRows = await tx.escapeInventory.findMany({
            where: { escapeId: escape.id, date: dayStart },
          });

          let chosen: { slot: any; inv: any; rate: number } | null = null;
          for (const slot of slots) {
            const inv = invRows.find((row: any) => row.slotId === slot.id);
            if (!inv || inv.availableSpots < guests) continue;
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
              'This escape slot does not have enough available capacity.',
            );
          }
          const held = await tx.escapeInventory.updateMany({
            where: { id: chosen.inv.id, availableSpots: { gte: guests } },
            data: { availableSpots: { decrement: guests } },
          });
          if (held.count !== 1) {
            throw new ConflictException(
              'This escape slot was just booked out. Try another date.',
            );
          }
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
          if (inv.availableSeats < guests) {
            throw new ConflictException(
              'This transport does not have enough available seats.',
            );
          }
          const rule = pickRateRule(transport.rateTypes as any, guests, inv.id);
          const base = inv.rateOverride ?? rule?.baseRate;
          if (base == null) {
            throw new ConflictException(
              'No rate is set for this transport trip.',
            );
          }
          const unitRate = applyDiscount(base, rule as any, guests);
          const held = await tx.transportInventory.updateMany({
            where: { id: inv.id, availableSeats: { gte: guests } },
            data: { availableSeats: { decrement: guests } },
          });
          if (held.count !== 1) {
            throw new ConflictException(
              'This transport was just booked out. Try another departure.',
            );
          }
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

        const createdBooking = await tx.booking.create({
          data: {
            bookingRef,
            propertyId: listing.id,
            guestId: guestUserId!,
            hostId: hostUserId,
            type: bookingType as any,
            amount,
            currency: listing.currencyCode,
            expiresAt: finalExpiresAt,
            status,
            paymentStatus,
            customerName: dto.customerName || guestUser?.name || 'Guest',
            customerPhone: dto.customerPhone || guestUser?.phone || '',
            customerEmail: dto.customerEmail || guestUser?.email || null,
            specialRequests: dto.specialRequests || null,
            idempotencyKey,
            ...(isSimulated
              ? {
                  payment: {
                    create: {
                      userId: guestUserId!,
                      amount,
                      status: 'PAID',
                      provider: 'SIMULATED',
                      providerRef: `SIM-${Date.now()}`,
                    },
                  },
                }
              : {}),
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

        return tx.booking.findUniqueOrThrow({
          where: { id: createdBooking.id },
          include: BOOKING_RESPONSE_INCLUDE,
        });
      })
      .catch(async (err: any) => {
        // Two identical requests can pass the check together. The unique index
        // lets only one write. The loser rolls back its inventory deduction and
        // returns the winner's booking.
        if (
          idempotencyKey &&
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const existing = await this.prisma.booking.findFirst({
            where: { guestId: guestUserId!, idempotencyKey },
            include: BOOKING_RESPONSE_INCLUDE,
          });
          if (existing) return existing;
        }
        throw err;
      });

    if (!isSimulated && booking.expiresAt) {
      await this.enqueueHoldExpiry(booking.id, booking.expiresAt);
    }

    await this.enqueueNotification(
      isSimulated
        ? BOOKING_CONFIRMED_NOTIFICATION_JOB
        : BOOKING_CREATED_NOTIFICATION_JOB,
      { bookingId: booking.id },
      `${isSimulated ? 'booking-confirmed' : 'booking-created'}-notification-${booking.id}`,
    );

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
    userId: string,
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
    if (booking.guestId !== userId) {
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
          guestId: userId,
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

    await this.cancelHoldExpiry(id);

    return { success: true, message: 'Hold released successfully' };
  }

  async getGuestBookingsGrouped(
    userId: string,
  ): Promise<GuestBookingsGroupedDto> {
    const bookings = await this.prisma.booking.findMany({
      where: { guestId: userId },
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
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const items = bookings.map((booking) => toGuestBookingItem(booking, todayStr));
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
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const grouped = await this.getGuestBookingsGrouped(userId);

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
      where: { OR: [{ id }, { bookingRef: id }] },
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
    if (!booking) throw new NotFoundException('Booking not found');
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

  async getReceipt(id: string, userId: string, userRole: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { OR: [{ id }, { bookingRef: id }] },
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
    const where: any =
      role === 'host' ? { hostId: userId } : { guestId: userId };
    const bookings = await this.prisma.booking.findMany({
      where,
      include: {
        property: {
          include: {
            partner: { include: { user: { select: { name: true } } } },
          },
        },
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        payment: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return bookings.map((booking) => formatBooking(booking));
  }

  // ─── Cancel Booking (guest, host, or admin) ────────────────────────────────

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

    await this.cancelHoldExpiry(booking.id);

    // The log records who cancelled, the reason, and the money.
    this.logger.log(
      `Booking ${booking.bookingRef} cancelled by ${cancelledBy} (userId=${userId}). Reason: ${trimmedReason || 'none'}. Refund: ${refundAmountNgwee} Ngwee. Penalty: ${penaltyFeeNgwee} Ngwee.`,
    );

    await this.enqueueNotification(
      BOOKING_CANCELLED_NOTIFICATION_JOB,
      { bookingId: booking.id, cancelledBy },
      `booking-cancelled-notification-${booking.id}`,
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

    await this.enqueueNotification(
      BOOKING_STATUS_UPDATED_NOTIFICATION_JOB,
      { bookingId: booking.id, status },
      `booking-status-updated-${booking.id}-${status}`,
    );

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

    await this.enqueueNotification(
      BOOKING_CHECKED_IN_NOTIFICATION_JOB,
      { bookingId: booking.id },
      `booking-checked-in-${booking.id}`,
    );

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

    await this.enqueueNotification(
      BOOKING_CHECKED_OUT_NOTIFICATION_JOB,
      { bookingId: booking.id },
      `booking-checked-out-${booking.id}`,
    );
    await this.enqueueReceipt(updated.id);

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
   * Ends one 10-minute hold. The delayed Redis job calls this, and the cron
   * calls it as a safety net.
   *
   * The conditional update is the atomic claim: only one caller can move a
   * PENDING, UNPAID booking to FAILED. A payment confirmation that wins first
   * keeps the booking, and this method then restores nothing.
   */
  async expireHold(bookingId: string): Promise<boolean> {
    const now = new Date();
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });
    if (!booking) return false;

    const expired = await this.prisma.$transaction(async (tx) => {
      const transition = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          expiresAt: { lte: now },
        },
        data: { status: 'FAILED', expiresAt: null },
      });
      if (transition.count !== 1) return false;
      await this.restoreInventoryForBooking(tx, booking);
      return true;
    });
    if (expired) {
      await this.enqueueNotification(
        BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
        { bookingId },
        `hold-expired-notification-${bookingId}`,
      );
    }
    return expired;
  }

  // ─── Scheduled Job: Auto-Expire PENDING Holds ──────────────────────────────────

  /**
   * Runs every minute as a safety net for a lost Redis job. It finds PENDING
   * UNPAID bookings past their window and calls expireHold for each one.
   */
  @Cron('*/60 * * * * *', {
    name: 'expire-pending-holds',
  })
  async handleExpiredHolds() {
    const overdue = await this.prisma.booking.findMany({
      where: {
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        expiresAt: { lt: new Date() },
      },
      select: { id: true, bookingRef: true },
      take: 100,
    });

    if (overdue.length === 0) {
      return;
    }

    this.logger.log(`Found ${overdue.length} expired hold(s). Processing...`);

    const processed: string[] = [];
    const errored: string[] = [];

    for (const booking of overdue) {
      try {
        if (await this.expireHold(booking.id)) {
          processed.push(booking.bookingRef);
        }
      } catch (err: any) {
        this.logger.error(
          `Failed to expire hold for booking ${booking.bookingRef}: ${err.message}`,
          err.stack,
        );
        errored.push(booking.bookingRef);
      }
    }

    this.logger.log(
      `Expired ${processed.length} hold(s). Failures: ${errored.length}.`,
    );
  }
}
