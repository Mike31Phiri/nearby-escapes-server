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
  PAYMENT_LATE_JOB,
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
import { BookingStatus, Prisma, PropertyStatus } from '@prisma/client';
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

  async create(userId: string | undefined, dto: CreateBookingDto) {
    const propertyId = dto.propertyId || dto.listingId;
    if (!propertyId) {
      throw new BadRequestException('propertyId (or listingId) is required');
    }

    let property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      include: {
        host: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        stays: { where: { deletedAt: null, isActive: true } },
        experiences: { where: { deletedAt: null, isActive: true } },
        transports: { where: { deletedAt: null, isActive: true } },
      },
    });

    if (!property) {
      property = await this.prisma.property.findFirst({
        where: {
          OR: [
            { name: { contains: propertyId, mode: 'insensitive' } },
            ...(dto.listingType
              ? [{ type: dto.listingType.toUpperCase() as any }]
              : []),
          ],
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: {
          host: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          stays: { where: { deletedAt: null, isActive: true } },
          experiences: { where: { deletedAt: null, isActive: true } },
          transports: { where: { deletedAt: null, isActive: true } },
        },
      });
      if (!property) {
        property = await this.prisma.property.findFirst({
          where: { status: 'ACTIVE', deletedAt: null },
          include: {
            host: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            stays: { where: { deletedAt: null } },
            experiences: { where: { deletedAt: null } },
            transports: { where: { deletedAt: null } },
          },
        });
      }
    }

    if (!property) throw new NotFoundException('Property not found');
    if (
      property.deletedAt ||
      (property.status !== 'ACTIVE' &&
        !(property.type === 'STAY' && property.status === 'BOOKED'))
    ) {
      throw new BadRequestException('Property is not available');
    }

    // A property host may create the same booking on behalf of a guest. Their
    // own account must not be recorded as the guest for their property.
    const bookingActor = userId
      ? await this.prisma.user.findUnique({ where: { id: userId } })
      : null;
    const isHostBookingForGuest =
      bookingActor?.role === 'HOST' && bookingActor.id === property.hostId;
    if (isHostBookingForGuest && !dto.customerEmail?.trim()) {
      throw new BadRequestException(
        'customerEmail is required when a host creates a booking for a guest',
      );
    }

    // Resolve the guest user. Both guest and host initiated bookings then use
    // the same date-based inventory reservation transaction below.
    let guestUserId = isHostBookingForGuest ? undefined : userId;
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

    if (property.hostId === guestUserId) {
      throw new BadRequestException('Cannot book your own property');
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

    // Resolve specific unit and unit price
    let unitPrice = 0;
    let stayId: string | null = null;
    let stayCheckInAt: Date | null = null;
    let stayCheckOutAt: Date | null = null;
    let experienceId: string | null = null;
    let transportId: string | null = null;

    if (property.type === 'STAY') {
      const stay = dto.stayId
        ? property.stays.find((s) => s.id === dto.stayId)
        : property.stays[0];
      if (!stay) {
        throw new ConflictException('This property has no active stay inventory.');
      }
      stayId = stay.id;
      unitPrice = stay.rate;

      if (!dto.checkIn || !dto.checkOut) {
        throw new BadRequestException(
          'checkIn and checkOut dates are required for stays',
        );
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(dto.checkOut)) {
        throw new BadRequestException('Stay check-in and check-out must be date-only values (YYYY-MM-DD)');
      }
      const checkInDate = dto.checkIn;
      const checkOutDate = dto.checkOut;
      if (checkInDate >= checkOutDate) {
        throw new BadRequestException(
          'checkOut date must be after checkIn date',
        );
      }

      const propertyDraft =
        (property.draftData as Record<string, any> | null) ?? {};
      const policies = propertyDraft.policies ?? {};
      const schedule = policies.schedule ?? propertyDraft.schedule ?? {};
      const checkInTime = schedule.checkInFrom || '14:00';
      const checkOutTime = schedule.checkOutBefore || '10:30';
      const checkInAt = this.combineDateAndTimeInZone(checkInDate, checkInTime);
      const checkOutAt = this.combineDateAndTimeInZone(checkOutDate, checkOutTime);
      if (checkInAt >= checkOutAt) {
        throw new BadRequestException(
          'Check-out time must be after check-in time',
        );
      }
      if (checkInAt <= now) {
        throw new BadRequestException('Check-in must be in the future');
      }
      stayCheckInAt = checkInAt;
      stayCheckOutAt = checkOutAt;

      if (stayId) {
        const checkInDay = this.dateInTimeZone(checkInAt);
        const checkOutDay = this.dateInTimeZone(checkOutAt);
        const blocks = await this.prisma.stayDateBlock.findMany({
          where: {
            stayId,
            status: 'ACTIVE',
            startDate: { lte: new Date(`${checkOutDay}T00:00:00.000Z`) },
            endDate: { gte: new Date(`${checkInDay}T00:00:00.000Z`) },
          },
          select: {
            id: true,
            reason: true,
            startDate: true,
            endDate: true,
            checkInAt: true,
            checkOutAt: true,
          },
        });
        const overlappingBlock = blocks.find((block) => {
          if (block.checkOutAt && block.checkOutAt <= now) return false;
          const blockStart =
            block.checkInAt ||
            this.combineDateAndTimeInZone(block.startDate, '00:00');
          const blockEnd = block.checkOutAt || this.combineDateAndTimeInZone(
            new Date(block.endDate.getTime() + 86400000),
            '00:00',
          );
          return checkInAt < blockEnd && checkOutAt > blockStart;
        });
        if (overlappingBlock) {
          throw new ConflictException(
            `These dates are blocked by the host${overlappingBlock.reason ? ` (${overlappingBlock.reason})` : ''}.`,
          );
        }
      }

    } else if (property.type === 'EXPERIENCE') {
      const exp = dto.experienceId
        ? property.experiences.find((e) => e.id === dto.experienceId)
        : property.experiences[0];
      if (!exp) {
        throw new ConflictException('This property has no active experience units.');
      }
      experienceId = exp.id;
      unitPrice = exp.rate;

      if (!dto.date) {
        throw new BadRequestException(
          'date is required for experience bookings',
        );
      }
    } else if (property.type === 'TRANSPORT') {
      const trans = dto.transportId
        ? property.transports.find((t) => t.id === dto.transportId)
        : property.transports[0];
      if (!trans) {
        throw new ConflictException('This property has no active transport units.');
      }
      transportId = trans.id;
      unitPrice = trans.rate;

      if (!dto.date) {
        throw new BadRequestException(
          'date is required for transport bookings',
        );
      }

    }

    const booking = await this.prisma.$transaction(async (tx) => {
      // A retried request must not deduct inventory twice or make a second
      // booking. A match on guest id, idempotency key, and listing returns the
      // booking that the first request already holds.
      if (idempotencyKey) {
        const existing = await tx.booking.findFirst({
          where: { guestId: guestUserId!, idempotencyKey },
          include: BOOKING_RESPONSE_INCLUDE,
        });
        if (existing) {
          if (existing.propertyId !== property.id) {
            throw new ConflictException(
              'This idempotency key belongs to a booking for another listing.',
            );
          }
          return existing;
        }
      }

      let stayInventoryId: string | null = null;
      let experienceSlotId: string | null = null;
      let transportInventoryId: string | null = null;

      if (property.type === 'STAY' && stayId) {
        if (!stayCheckInAt || !stayCheckOutAt) {
          throw new BadRequestException(
            'Stay check-in and check-out timestamps are required',
          );
        }

        const lockedInventories = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "StayInventory"
          WHERE "stayId" = ${stayId}
            AND "isActive" = true
            AND "deletedAt" IS NULL
          ORDER BY "id"
          FOR UPDATE
        `;
        if (lockedInventories.length === 0) {
          throw new ConflictException(
            'No stay inventory is currently available.',
          );
        }

        const stayInventories = await tx.stayInventory.findMany({
          where: { id: { in: lockedInventories.map(({ id }) => id) } },
          orderBy: { createdAt: 'asc' },
        });

        let stayInv: (typeof stayInventories)[number] | undefined;
        for (const inventory of stayInventories) {
          const overlappingBookings = await tx.stayBooking.count({
            where: {
              stayInventoryId: inventory.id,
              checkIn: { lt: stayCheckOutAt },
              checkOut: { gt: stayCheckInAt },
              booking: {
                OR: [
                  { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
                  { status: 'PENDING', expiresAt: { gt: now } },
                ],
              },
            },
          });

          if (overlappingBookings < inventory.total) {
            stayInv = inventory;
            break;
          }
        }
        if (!stayInv) {
          throw new ConflictException(
            'These dates have no available room or unit capacity.',
          );
        }
        stayInventoryId = stayInv.id;
      } else if (property.type === 'EXPERIENCE' && experienceId) {
        const lockedSlots = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "ExperienceSlot"
          WHERE "experienceId" = ${experienceId}
            AND "isActive" = true
            AND "deletedAt" IS NULL
          ORDER BY "id"
          FOR UPDATE
        `;
        const slots = await tx.experienceSlot.findMany({
          where: { id: { in: lockedSlots.map(({ id }) => id) } },
          orderBy: { createdAt: 'asc' },
        });
        const expSlot = slots.find((slot) => slot.available >= dto.guests);
        if (!expSlot) {
          throw new ConflictException(
            'This experience slot does not have enough available capacity.',
          );
        }
        // Take the seats before the booking row is written. The conditional
        // update makes the check and the decrement one atomic step.
        const held = await tx.experienceSlot.updateMany({
          where: { id: expSlot.id, available: { gte: dto.guests } },
          data: {
            booked: { increment: dto.guests },
            available: { decrement: dto.guests },
          },
        });
        if (held.count !== 1) {
          throw new ConflictException(
            'This experience slot was just booked out. Try another date.',
          );
        }
        experienceSlotId = expSlot.id;
      } else if (property.type === 'TRANSPORT' && transportId) {
        const lockedInventories = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "TransportInventory"
          WHERE "transportId" = ${transportId}
            AND "isActive" = true
            AND "deletedAt" IS NULL
          ORDER BY "id"
          FOR UPDATE
        `;
        const inventories = await tx.transportInventory.findMany({
          where: { id: { in: lockedInventories.map(({ id }) => id) } },
          orderBy: { createdAt: 'asc' },
        });
        const transInv = inventories.find(
          (inventory) => inventory.available >= dto.guests,
        );
        if (!transInv) {
          throw new ConflictException(
            'This transport does not have enough available seats.',
          );
        }
        // Take the seats before the booking row is written. The conditional
        // update makes the check and the decrement one atomic step.
        const held = await tx.transportInventory.updateMany({
          where: { id: transInv.id, available: { gte: dto.guests } },
          data: {
            booked: { increment: dto.guests },
            available: { decrement: dto.guests },
          },
        });
        if (held.count !== 1) {
          throw new ConflictException(
            'This transport was just booked out. Try another date.',
          );
        }
        transportInventoryId = transInv.id;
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
          propertyId: property.id,
          guestId: guestUserId!,
          hostId: property.hostId,
          type: property.type as any,
          amount: unitPrice * dto.guests,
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
                    amount: unitPrice * dto.guests,
                    status: 'PAID',
                    provider: 'SIMULATED',
                    providerRef: `SIM-${Date.now()}`,
                  },
                },
              }
            : {}),
        },
      });

      if (property.type === 'STAY' && stayId) {
        const inventoryId = stayInventoryId;
        const checkInAt = stayCheckInAt;
        const checkOutAt = stayCheckOutAt;
        if (!inventoryId || !checkInAt || !checkOutAt) {
          throw new BadRequestException(
            'Stay inventory and timestamps are required',
          );
        }
        await tx.stayBooking.create({
          data: {
            bookingId: createdBooking.id,
            stayId,
            stayInventoryId: inventoryId,
            checkIn: checkInAt,
            checkOut: checkOutAt,
            guests: dto.guests,
          },
        });
      } else if (property.type === 'EXPERIENCE' && experienceId) {
        const slotId = experienceSlotId;
        if (!slotId || !dto.date) {
          throw new BadRequestException(
            'Experience slot and date are required',
          );
        }
        await tx.experienceBooking.create({
          data: {
            bookingId: createdBooking.id,
            experienceId,
            experienceSlotId: slotId,
            date: new Date(dto.date),
            guests: dto.guests,
          },
        });
      } else if (property.type === 'TRANSPORT' && transportId) {
        const inventoryId = transportInventoryId;
        if (!inventoryId || !dto.date) {
          throw new BadRequestException(
            'Transport inventory and date are required',
          );
        }
        await tx.transportBooking.create({
          data: {
            bookingId: createdBooking.id,
            transportId,
            transportInventoryId: inventoryId,
            date: new Date(dto.date),
            seats: dto.guests,
          },
        });
      }

      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Property"
        WHERE "id" = ${property.id}
        FOR UPDATE
      `;

      await this.syncPropertyStatus(tx, property.id);

      return tx.booking.findUniqueOrThrow({
        where: { id: createdBooking.id },
        include: BOOKING_RESPONSE_INCLUDE,
      });
    }).catch(async (err: any) => {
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

    return formatBooking(booking);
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
      await this.syncPropertyStatus(tx, booking.propertyId);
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
            images: { orderBy: { sortOrder: 'asc' }, take: 1 },
            host: { select: { id: true, name: true, phone: true } },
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
            host: { select: { id: true, name: true, phone: true } },
            images: { orderBy: { sortOrder: 'asc' }, take: 1 },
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
        property: { select: { name: true } },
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
      propertyName: booking.property.name,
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
        property: { include: { host: { select: { name: true } } } },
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
        : booking.hostId === userId || booking.property?.hostId === userId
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
      await this.syncPropertyStatus(tx, booking.propertyId);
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
    if (booking.hostId !== userId && booking.property.hostId !== userId) {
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
      booking.property.hostId !== userId &&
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
      booking.property.hostId !== userId &&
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
      await this.syncPropertyStatus(tx, booking.propertyId);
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
   * Restores inventory for a booking based on its type (stay, experience, transport).
   * Must be called within a $transaction (tx) so the restore + status sync are atomic.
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
      if (sb?.checkedInAt && sb.stayInventory) {
        await tx.stayInventory.updateMany({
          where: { id: sb.stayInventory.id, booked: { gt: 0 } },
          data: { booked: { decrement: 1 }, available: { increment: 1 } },
        });
      }
    } else if (booking.experienceBooking) {
      const eb = await tx.experienceBooking.findUnique({
        where: { bookingId: booking.id },
        include: { experienceSlot: true },
      });
      if (eb && eb.experienceSlot) {
        await tx.experienceSlot.update({
          where: { id: eb.experienceSlot.id },
          data: {
            booked: { decrement: eb.guests },
            available: { increment: eb.guests },
          },
        });
      }
    } else if (booking.transportBooking) {
      const tb = await tx.transportBooking.findUnique({
        where: { bookingId: booking.id },
        include: { transportInventory: true },
      });
      if (tb && tb.transportInventory) {
        await tx.transportInventory.update({
          where: { id: tb.transportInventory.id },
          data: {
            booked: { decrement: tb.seats },
            available: { increment: tb.seats },
          },
        });
      }
    }
  }

  /**
   * Syncs the property status based on remaining available inventory.
   * - If all inventory units have 0 available → BOOKED
   * - If at least one unit has available > 0 → ACTIVE
   * Must be called within a $transaction (tx).
   */
  private async syncPropertyStatus(tx: any, propertyId: string): Promise<void> {
    const property = await tx.property.findUnique({
      where: { id: propertyId },
      include: {
        stays: {
          where: { deletedAt: null },
          include: { inventory: true },
        },
        experiences: {
          where: { deletedAt: null },
          include: { slots: true },
        },
        transports: {
          where: { deletedAt: null },
          include: { inventory: true },
        },
      },
    });

    if (!property || property.deletedAt) return;

    // Stay availability is date-range based, not a property-wide counter.
    // A fully occupied stay is still bookable for dates after its reservations.
    if (property.type === 'STAY') {
      if (property.status === PropertyStatus.BOOKED) {
        await tx.property.update({
          where: { id: propertyId },
          data: { status: PropertyStatus.ACTIVE },
        });
      }
      return;
    }

    let totalAvailable = 0;
    let totalUnits = 0;

    if (property.type === 'EXPERIENCE') {
      for (const exp of property.experiences) {
        const slots = exp.slots || [];
        for (const slot of slots) {
          totalUnits++;
          totalAvailable += slot.available;
        }
      }
    } else if (property.type === 'TRANSPORT') {
      for (const trans of property.transports) {
        const inventories = trans.inventory || [];
        for (const inv of inventories) {
          totalUnits++;
          totalAvailable += inv.available;
        }
      }
    }

    if (
      totalUnits > 0 &&
      totalAvailable === 0 &&
      property.status !== PropertyStatus.BOOKED
    ) {
      await tx.property.update({
        where: { id: propertyId },
        data: { status: PropertyStatus.BOOKED },
      });
    } else if (
      totalAvailable > 0 &&
      property.status === PropertyStatus.BOOKED
    ) {
      await tx.property.update({
        where: { id: propertyId },
        data: { status: PropertyStatus.ACTIVE },
      });
    }
  }

  /**
   * Confirms one paid booking. The payment worker adds the job after it writes
   * the payment row. This worker writes the booking row, then adds one
   * notification job and one receipt job.
   */
  async confirmPaid(bookingId: string, paidAt: Date): Promise<void> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        bookingRef: true,
        guestId: true,
        hostId: true,
        status: true,
        paymentStatus: true,
      },
    });
    if (!booking) return;

    const confirmed = await this.prisma.$transaction(async (tx) => {
      const transition = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          expiresAt: { gt: paidAt },
        },
        data: {
          status: 'CONFIRMED',
          paymentStatus: 'PAID',
          expiresAt: null,
        },
      });
      return transition.count === 1;
    });

    if (confirmed) {
      await this.cancelHoldExpiry(bookingId);
      await this.enqueueNotification(
        BOOKING_CONFIRMED_NOTIFICATION_JOB,
        {
          bookingId,
          bookingRef: booking.bookingRef,
          guestId: booking.guestId,
          hostId: booking.hostId,
        },
        `booking-confirmed-notification-${bookingId}`,
      );
      await this.enqueueReceipt(bookingId);
      return;
    }

    if (booking.status === 'CONFIRMED' && booking.paymentStatus === 'PAID') {
      return;
    }

    this.logger.error(
      `Payment for booking ${booking.bookingRef} arrived after the hold closed; it needs refund or reconciliation.`,
    );
    await this.enqueueNotification(
      PAYMENT_LATE_JOB,
      { bookingId },
      `late-payment-${bookingId}`,
    );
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
      await this.syncPropertyStatus(tx, booking.propertyId);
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
