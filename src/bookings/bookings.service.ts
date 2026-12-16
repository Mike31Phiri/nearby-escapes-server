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
import { NotificationsService } from '../notifications/notifications.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import {
  GuestBookingsGroupedDto,
  GetGuestBookingsQueryDto,
} from './dto/guest-bookings.dto';
import { GuestBookingItemDto } from './dto/guest-bookings.dto';
import { HostCancelReservationResponseDto } from './dto/host-cancel.dto';
import { ConfirmCheckInDto } from './dto/confirm-check-in.dto';
import { Prisma } from '@prisma/client';
import { BookingStatus, PropertyStatus } from '@prisma/client';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { BOOKING_EVENTS_QUEUE, BOOKING_HOLD_EXPIRED_JOB } from '../queues/queues.constants';
import {
  formatBooking,
  groupBookingsByCategory,
  toGuestBookingItem,
  toGuestPackageBookingItem,
} from './bookings.mapper';

const BOOKING_REFERENCE_LOCK_KEY = 94721531;

@Injectable()
export class BookingsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    @InjectQueue(BOOKING_EVENTS_QUEUE) private bookingEventsQueue: Queue,
  ) {}

  private readonly logger = new Logger(BookingsService.name);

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
        experiences: {
          where: { deletedAt: null, isActive: true },
          include: { priceTiers: { orderBy: { minGuests: 'asc' } } },
        },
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
          experiences: {
            where: { deletedAt: null, isActive: true },
            include: { priceTiers: { orderBy: { minGuests: 'asc' } } },
          },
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
            experiences: {
              where: { deletedAt: null },
              include: { priceTiers: { orderBy: { minGuests: 'asc' } } },
            },
            transports: { where: { deletedAt: null } },
          },
        });
      }
    }

    if (!property) throw new NotFoundException('Property not found');
    if (
      property.deletedAt ||
      (property.status !== 'ACTIVE' &&
        (!['STAY', 'EXPERIENCE'].includes(property.type) ||
          property.status !== 'BOOKED'))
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
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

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
    let experienceDate: Date | null = null;
    let experienceDay: string | null = null;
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
      const applicableTier = [...exp.priceTiers]
        .filter((tier) => dto.guests >= tier.minGuests)
        .sort((a, b) => b.minGuests - a.minGuests)[0];
      unitPrice = applicableTier?.rate ?? exp.rate;

      if (!dto.date) {
        throw new BadRequestException(
          'date is required for experience bookings',
        );
      }
      const requestedDate = new Date(dto.date);
      if (Number.isNaN(requestedDate.getTime())) {
        throw new BadRequestException('A valid experience date is required');
      }
      experienceDay = this.dateInTimeZone(requestedDate);
      experienceDate = new Date(`${experienceDay}T00:00:00.000Z`);
      if (!dto.experienceSlotId) {
        throw new BadRequestException(
          'experienceSlotId is required for experience bookings',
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
          const overlappingBookings = await tx.stayBooking.aggregate({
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
            _sum: { units: true },
          });

          if ((overlappingBookings._sum.units ?? 0) < inventory.total) {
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
        const expSlot = slots.find((slot) => slot.id === dto.experienceSlotId);
        if (!expSlot) {
          throw new ConflictException(
            'The selected experience slot is not active for this experience.',
          );
        }
        if (!experienceDate || !experienceDay) {
          throw new BadRequestException('Experience date is required');
        }
        const eventStart = this.combineDateAndTimeInZone(
          experienceDay,
          expSlot.startTime,
        );
        if (eventStart <= now) {
          throw new BadRequestException(
            'The selected experience slot must be in the future.',
          );
        }
        const nextDay = new Date(experienceDate.getTime() + 86400000);
        const currentCapacity = await tx.experienceBooking.aggregate({
          where: {
            experienceSlotId: expSlot.id,
            date: { gte: experienceDate, lt: nextDay },
            booking: {
              OR: [
                { status: { in: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] } },
                { status: 'PENDING', expiresAt: { gt: now } },
              ],
            },
          },
          _sum: { guests: true },
        });
        const reservedGuests = currentCapacity._sum.guests ?? 0;
        if (reservedGuests + dto.guests > expSlot.maxCapacity) {
          throw new ConflictException(
            'The selected experience slot has insufficient capacity for this date.',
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
        if (!experienceDate) {
          throw new BadRequestException('Experience date is required');
        }
        await tx.experienceBooking.create({
          data: {
            bookingId: createdBooking.id,
            experienceId,
            experienceSlotId: slotId,
            date: experienceDate,
            guests: dto.guests,
            ratePerGuest: unitPrice,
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
        const inventoryUpdate = await tx.transportInventory.updateMany({
          where: {
            id: inventoryId,
            available: { gte: dto.guests },
          },
          data: {
            booked: { increment: dto.guests },
            available: { decrement: dto.guests },
          },
        });
        if (inventoryUpdate.count !== 1) {
          throw new ConflictException(
            'This transport does not have enough available seats.',
          );
        }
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
        include: {
          property: true,
          guest: true,
          payment: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
        },
      });
    });


    if (booking.status === 'PENDING' && booking.expiresAt) {
      const delay = Math.max(0, booking.expiresAt.getTime() - Date.now());
      await this.bookingEventsQueue
        .add(
          BOOKING_HOLD_EXPIRED_JOB,
          { bookingId: booking.id },
          { jobId: `hold-expiry-${booking.id}`, delay },
        )
        .catch((err: Error) =>
          this.logger.error(`Could not schedule booking hold expiry: ${err.message}`),
        );
    }

    const listingName = property.name;
    const checkInStr = dto.checkIn
      ? new Date(dto.checkIn).toLocaleDateString('en-ZM', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : 'TBD';
    const checkOutStr = dto.checkOut
      ? new Date(dto.checkOut).toLocaleDateString('en-ZM', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : 'TBD';

    if (isSimulated) {
      await this.notifications
        .onBookingConfirmed({
          guestUserId: guestUserId!,
          guestEmail: guestUser.email,
          guestName: guestUser.name || 'Guest',
          hostUserId: property.hostId,
          hostEmail: property.host.email,
          hostName: property.host.name || 'Host',
          bookingRef: booking.bookingRef,
          listingId: property.id,
          listingName,
          checkIn: checkInStr,
          checkOut: checkOutStr,
          guests: dto.guests,
          amountZMW: unitPrice * dto.guests,
        })
        .catch(() => null);
    } else {
      await this.notifications
        .onBookingCreated({
          guestUserId: guestUserId!,
          guestEmail: guestUser.email,
          guestName: guestUser.name || 'Guest',
          hostUserId: property.hostId,
          hostEmail: property.host.email,
          hostName: property.host.name || 'Host',
          bookingRef: booking.bookingRef,
          listingId: property.id,
          listingName,
          checkIn: checkInStr,
          checkOut: checkOutStr,
          guests: dto.guests,
          amountZMW: unitPrice * dto.guests,
        })
        .catch(() => null);
    }

    return formatBooking(booking);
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
    if (booking.packageBookingId) {
      throw new BadRequestException('Package inclusions must be cancelled or released together through the package booking.');
    }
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


    return { success: true, message: 'Hold released successfully' };
  }

  async confirmPaidFromGateway(
    tx: any,
    bookingId: string,
    paidAt: Date,
  ): Promise<{ count: number }> {
    return tx.booking.updateMany({
      where: {
        id: bookingId,
        status: 'PENDING',
        expiresAt: { gt: paidAt },
      },
      data: {
        paymentStatus: 'PAID',
        status: 'CONFIRMED',
        expiresAt: null,
      },
    });
  }

  async getGuestBookingsGrouped(
    userId: string,
  ): Promise<GuestBookingsGroupedDto> {
    const [bookings, packageBookings] = await Promise.all([
      this.prisma.booking.findMany({
      where: { guestId: userId, packageBookingId: null },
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
      }),
      this.prisma.packageBooking.findMany({
        where: { guestId: userId },
        include: {
          package: {
            include: {
              inclusions: {
                orderBy: { sortOrder: 'asc' },
                include: { property: { select: { location: true } } },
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
            method: true,
            paidAt: true,
            receiptUrl: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        invoice: {
          select: {
            id: true,
            provider: true,
            invoiceNumber: true,
            invoiceUrl: true,
            status: true,
            createdAt: true,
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
      method: booking.payment.method,
      paidAt: booking.payment.paidAt || booking.payment.updatedAt,
      issuedAt: booking.payment.createdAt,
      invoice: booking.invoice,
    };
  }

  async findMyBookings(userId: string, role?: string) {
    const where: any = role === 'host'
      ? { hostId: userId }
      : { guestId: userId, packageBookingId: null };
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
    const items = bookings.map((booking) => formatBooking(booking));
    if (role === 'host') return items;

    const packageBookings = await this.prisma.packageBooking.findMany({
      where: { guestId: userId },
      include: {
        package: {
          include: {
            inclusions: {
              orderBy: { sortOrder: 'asc' },
              include: {
                property: { include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 } } },
              },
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
      paymentStatus: booking.payment?.status?.toLowerCase() || booking.paymentStatus.toLowerCase(),
      hold: {
        isHoldActive: Boolean(holdActive),
        expiresAt: booking.expiresAt?.toISOString() || null,
        expiresInSeconds: holdActive ? Math.max(0, Math.floor((booking.expiresAt.getTime() - Date.now()) / 1000)) : 0,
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
        location: booking.package.inclusions.map((item: any) => item.property.location).filter(Boolean).join(' · '),
        image: booking.package.imageUrl || booking.package.inclusions[0]?.property.images?.[0]?.url || null,
      },
      guests: booking.guests,
      dates: { startDate: booking.startDate.toISOString().slice(0, 10) },
      guest: { id: booking.guestId, name: booking.customerName, email: booking.customerEmail, phone: booking.customerPhone },
      invoice: booking.invoice ? { invoiceNumber: booking.invoice.invoiceNumber, invoiceUrl: booking.invoice.invoiceUrl, status: booking.invoice.status } : null,
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
    };
  }

  async cancel(idOrBookingRef: string, userId: string, reason?: string) {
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
    if (booking.packageBookingId) {
      throw new BadRequestException('Package inclusions must be cancelled together through the package booking.');
    }
    if (booking.guestId !== userId && booking.hostId !== userId) {
      throw new ForbiddenException();
    }
    if (booking.status === 'CANCELLED')
      throw new BadRequestException('Booking already cancelled');
    if (booking.status === 'COMPLETED')
      throw new BadRequestException('Cannot cancel completed booking');

    // Calculate refund based on cancellation policy
    const policy = 'MODERATE';
    let refundAmount = 0;
    const checkInTime = booking.stayBooking?.checkIn
      ? new Date(booking.stayBooking.checkIn).getTime()
      : 0;
    const daysUntilCheckIn = checkInTime
      ? Math.ceil((checkInTime - Date.now()) / (1000 * 60 * 60 * 24))
      : 0;

    switch (policy as string) {
      case 'FLEXIBLE':
        refundAmount = daysUntilCheckIn >= 1 ? booking.amount : 0;
        break;
      case 'MODERATE':
        refundAmount =
          daysUntilCheckIn >= 5 ? booking.amount : booking.amount * 0.5;
        break;
      case 'STRICT':
        refundAmount = 0;
        break;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const upd = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CANCELLED',
          expiresAt: null,
          refundAmount: Math.round(refundAmount),
          paymentStatus: refundAmount > 0 ? 'REFUNDED' : booking.paymentStatus,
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
      if (booking.packageBookingId) {
        const unfinishedItems = await tx.booking.count({
          where: {
            packageBookingId: booking.packageBookingId,
            status: { notIn: ['COMPLETED', 'CANCELLED'] },
          },
        });
        if (unfinishedItems === 0) {
          await tx.packageBooking.updateMany({
            where: { id: booking.packageBookingId, status: 'CONFIRMED' },
            data: { status: 'COMPLETED' },
          });
        }
      }
      return upd;
    });

    const cancelledBy =
      userId === booking.guestId
        ? 'guest'
        : userId === booking.hostId
          ? 'host'
          : 'admin';

    const [guestForCancel, hostForCancel] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: booking.guestId } }),
      this.prisma.user.findUnique({ where: { id: booking.hostId } }),
    ]);
    const cancelListingName = updated.property?.name || booking.bookingRef;


    await this.notifications.onBookingCancelled({
      guestUserId: booking.guestId,
      guestEmail: guestForCancel!.email,
      guestName: guestForCancel!.name || 'Guest',
      hostUserId: booking.hostId,
      hostEmail: hostForCancel!.email,
      hostName: hostForCancel!.name || 'Host',
      bookingRef: booking.bookingRef,
      listingId: booking.propertyId,
      listingName: cancelListingName,
      refundAmountNgwee: Math.round(refundAmount),
      cancelledBy,
    });

    return {
      status: 'cancelled',
      refundEligible: refundAmount > 0,
      refundAmount: Math.round(refundAmount),
      policy: policy.toLowerCase(),
      message:
        refundAmount > 0
          ? `Refund of ZMW ${(refundAmount / 100).toFixed(2)} processed. Amount will reflect in 5-7 business days.`
          : 'No refund applicable based on the cancellation policy.',
    };
  }

  // ─── 4.1 Host Cancels Reservation ──────────────────────────────────────────

  async hostCancel(
    bookingRefOrId: string,
    hostId: string,
    reason?: string,
  ): Promise<HostCancelReservationResponseDto> {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: bookingRefOrId }, { bookingRef: bookingRefOrId }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        guest: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.packageBookingId) {
      throw new BadRequestException('Package inclusions must be cancelled together through the package booking.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: hostId } });
    if (
      booking.hostId !== hostId &&
      booking.property.hostId !== hostId &&
      user?.role !== 'ADMIN' &&
      user?.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the host of this property can perform this cancellation',
      );
    }

    if (booking.status === 'CANCELLED') {
      throw new BadRequestException('This booking has already been cancelled');
    }
    if (booking.status === 'COMPLETED') {
      throw new BadRequestException('Cannot cancel a completed booking');
    }

    const cancellationReason = reason || 'Cancelled by host';
    const refundAmountNgwee = booking.amount;

    let penaltyFeeNgwee = 0;
    const now = new Date();
    const checkInDate =
      booking.stayBooking?.checkIn ||
      booking.experienceBooking?.date ||
      booking.transportBooking?.date;
    if (checkInDate) {
      const diffHours =
        (new Date(checkInDate).getTime() - now.getTime()) / (1000 * 60 * 60);
      if (diffHours < 48) {
        penaltyFeeNgwee = Math.round(booking.amount * 0.1);
      }
    }

    const cancellationDate = now.toISOString();

    // ── Reopen Inventory, Cancel Booking, and Sync Property Status ────────────────
    await this.prisma.$transaction(async (tx) => {
      if (booking.stayBooking?.checkedInAt) {
        await tx.stayInventory.updateMany({
          where: {
            id: booking.stayBooking.stayInventoryId,
            booked: { gt: 0 },
          },
          data: { booked: { decrement: 1 }, available: { increment: 1 } },
        });
      } else if (booking.transportBooking) {
        await tx.transportInventory.update({
          where: { id: booking.transportBooking.transportInventoryId },
          data: {
            booked: { decrement: booking.transportBooking.seats },
            available: { increment: booking.transportBooking.seats },
          },
        });
      }

      // 2. Set booking status to CANCELLED and clear hold expiration
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CANCELLED',
          expiresAt: null,
          refundAmount: refundAmountNgwee,
          specialRequests: booking.specialRequests
            ? `${booking.specialRequests} | Host Cancelled: ${cancellationReason}`
            : `Host Cancelled: ${cancellationReason}`,
        },
      });

      // 2.5 Sync property status based on restored inventory
      await this.syncPropertyStatus(tx, booking.propertyId);
    });


    // 4. Send cancellation notifications to guest and host
    await this.prisma.notification
      .create({
        data: {
          userId: booking.guestId,
          type: 'BOOKING_CANCELLED',
          title: 'Reservation Cancelled by Host',
          description: `Your booking ${booking.bookingRef} for ${booking.property.name} was cancelled by the host. A full refund of ZMW ${(refundAmountNgwee / 100).toFixed(2)} has been issued.${reason ? ` Reason: ${reason}` : ''}`,
        },
      })
      .catch(() => null);

    await this.prisma.notification
      .create({
        data: {
          userId: booking.hostId,
          type: 'BOOKING_CANCELLED',
          title: 'Reservation Cancelled',
          description: `You cancelled booking ${booking.bookingRef}. Inventory has been reopened and the guest has received a full refund.${penaltyFeeNgwee > 0 ? ` Penalty fee: ZMW ${(penaltyFeeNgwee / 100).toFixed(2)}.` : ''}`,
        },
      })
      .catch(() => null);

    return {
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      status: 'cancelled',
      inventoryReopened: true,
      refundAmountNgwee,
      penaltyFeeNgwee,
      cancellationDate,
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

    const guest = await this.prisma.user.findUnique({
      where: { id: booking.guestId },
    });
    await this.notifications.sendBookingStatusUpdate(
      guest!.email,
      guest!.name,
      booking.bookingRef,
      status,
    );

    return formatBooking(updated);
  }

  // ─── Host Check-In & Funds Release ──────────────────────────────────────────

  async checkIn(
    idOrBookingRef: string,
    userId: string,
    dto: ConfirmCheckInDto,
  ) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: idOrBookingRef }, { bookingRef: idOrBookingRef }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        invoice: true,
        packageBooking: { include: { invoice: true } },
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

    if (booking.status === 'CANCELLED' || booking.status === 'EXPIRED') {
      throw new BadRequestException(
        'Cannot check in a cancelled or expired booking',
      );
    }

    if (booking.stayBooking?.checkedInAt || booking.status === 'CHECKED_IN') {
      throw new BadRequestException('This booking has already been checked in');
    }

    if (booking.status === 'COMPLETED') {
      throw new BadRequestException('This booking has already completed');
    }

    if (booking.paymentStatus !== 'PAID' || booking.status !== 'CONFIRMED') {
      throw new BadRequestException(
        'Booking cannot be checked in until payment is confirmed',
      );
    }

    const submittedInvoiceNumber = dto.invoiceNumber?.trim();
    if (!submittedInvoiceNumber) {
      throw new BadRequestException('Invoice number is required to check in.');
    }
    const invoice = booking.packageBooking?.invoice ?? booking.invoice;
    if (
      !invoice ||
      invoice.status !== 'GENERATED' ||
      (invoice.invoiceNumber !== submittedInvoiceNumber &&
        invoice.providerId !== submittedInvoiceNumber)
    ) {
      throw new BadRequestException(
        'Invoice number does not match the paid invoice for this booking.',
      );
    }

    const commission = Math.round(booking.amount * 0.15);
    const netAmount = booking.amount - commission;
    await this.prisma.$transaction(async (tx) => {
      const verification = booking.packageBookingId
        ? await tx.booking.updateMany({
            where: {
              id: booking.id,
              packageBookingId: booking.packageBookingId,
              OR: [
                { packageInvoiceVerifiedByHostId: null },
                { packageInvoiceVerifiedByHostId: userId },
              ],
            },
            data: {
              packageInvoiceVerifiedAt: booking.packageInvoiceVerifiedAt || new Date(),
              packageInvoiceVerifiedByHostId: userId,
            },
          })
        : await tx.invoice.updateMany({
            where: {
              id: booking.invoice!.id,
              bookingId: booking.id,
              status: 'GENERATED',
              OR: [{ verifiedByHostId: null }, { verifiedByHostId: userId }],
            },
            data: {
              verifiedAt: booking.invoice!.verifiedAt || new Date(),
              verifiedByHostId: userId,
            },
          });
      if (verification.count !== 1) {
        throw new ConflictException(
          'This invoice was already verified by another host account.',
        );
      }

      await tx.payout.upsert({
        where: { bookingId: booking.id },
        create: {
          hostId: booking.hostId,
          bookingId: booking.id,
          amount: booking.amount,
          commission,
          netAmount,
          status: 'PENDING',
          method: dto.payoutMethod.trim(),
          destinationDetails:
            dto.payoutDestination as Prisma.InputJsonValue,
          requestedAt: null,
          bookingRefs: [booking.bookingRef],
        },
        update: {
          method: dto.payoutMethod.trim(),
          destinationDetails:
            dto.payoutDestination as Prisma.InputJsonValue,
        },
      });
    });

    // Step 1: Notify Guest to confirm check-in
    await this.prisma.notification
      .create({
        data: {
          userId: booking.guestId,
          type: 'CHECKED_IN',
          title: 'Check-in Confirmation Requested',
          description: `Host for ${booking.property.name} requested check-in confirmation for booking ${booking.bookingRef}. Please confirm your arrival.`,
          actionUrl: `/bookings/${booking.id}/confirm-check-in`,
          actionLabel: 'Confirm Check-In',
        },
      })
      .catch(() => null);

    return {
      message: 'Check-in initiated. Waiting for guest confirmation.',
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      checkInPending: true,
      invoiceVerified: true,
    };
  }

  async confirmCheckIn(
    idOrBookingRef: string,
    userId: string,
  ) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        OR: [{ id: idOrBookingRef }, { bookingRef: idOrBookingRef }],
      },
      include: {
        property: true,
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
        invoice: true,
        packageBooking: { include: { invoice: true } },
        payout: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (
      booking.guestId !== userId &&
      user?.role !== 'ADMIN' &&
      user?.role !== 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException(
        'Only the guest of this booking can confirm check-in',
      );
    }

    if (booking.stayBooking?.checkedInAt || booking.status === 'CHECKED_IN') {
      return {
        message: 'This booking has already been checked in',
        booking: formatBooking(booking),
      };
    }

    if (booking.status !== 'CONFIRMED' || booking.paymentStatus !== 'PAID') {
      throw new BadRequestException(
        'Only a paid, confirmed booking can be checked in',
      );
    }
    if (
      booking.packageBookingId
        ? !booking.packageInvoiceVerifiedAt
        : !booking.invoice?.verifiedAt
    ) {
      throw new BadRequestException(
        'The host must verify the paid invoice before check-in can be confirmed.',
      );
    }
    if (!booking.payout?.method || !booking.payout.destinationDetails) {
      throw new BadRequestException(
        'The host must provide payout method and destination details before check-in.',
      );
    }

    const checkedInBooking = await this.prisma.$transaction(async (tx) => {
      if (booking.stayBooking) {
        const checkIn = await tx.stayBooking.updateMany({
          where: { bookingId: booking.id, checkedInAt: null },
          data: { checkedInAt: new Date() },
        });
        if (checkIn.count !== 1) {
          throw new ConflictException('This booking has already been checked in.');
        }

        const inventory = await tx.stayInventory.updateMany({
          where: {
            id: booking.stayBooking.stayInventoryId,
            available: { gte: booking.stayBooking.units },
          },
          data: {
            booked: { increment: booking.stayBooking.units },
            available: { decrement: booking.stayBooking.units },
          },
        });
        if (inventory.count !== 1) {
          throw new ConflictException('No physical stay inventory is available.');
        }
      }

      await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'CHECKED_IN' },
        include: {
          property: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
        },
      });
      const payoutRequest = await tx.payout.updateMany({
        where: {
          bookingId: booking.id,
          status: 'PENDING',
        },
        data: { requestedAt: new Date() },
      });
      if (payoutRequest.count !== 1) {
        throw new ConflictException(
          'A pending payout request for this booking could not be found.',
        );
      }
      return tx.booking.findUniqueOrThrow({
        where: { id: booking.id },
        include: {
          property: true,
          stayBooking: true,
          experienceBooking: true,
          transportBooking: true,
          guest: true,
          payout: true,
        },
      });
    });

    // Notify Host that the guest confirmed physical arrival.
    await this.prisma.notification
      .create({
        data: {
          userId: booking.hostId,
          type: 'CHECKED_IN',
          title: 'Guest Checked In',
          description: `The guest confirmed arrival for booking ${booking.bookingRef}. Payout is pending processing.`,
        },
      })
      .catch(() => null);

    // Notify Guest about check-in completion
    await this.prisma.notification
      .create({
        data: {
          userId: booking.guestId,
          type: 'CHECKED_IN',
          title: 'Check-in Complete',
          description: `You are confirmed checked in to ${booking.property.name}. Enjoy your stay!`,
        },
      })
      .catch(() => null);

    return {
      message: 'Check-in confirmed successfully.',
      booking: formatBooking(checkedInBooking),
      payout: checkedInBooking.payout
        ? {
            id: checkedInBooking.payout.id,
            amount: checkedInBooking.payout.amount,
            commission: checkedInBooking.payout.commission,
            netAmount: checkedInBooking.payout.netAmount,
            status: checkedInBooking.payout.status.toLowerCase(),
          }
        : null,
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

    // Notify Guest
    await this.prisma.notification
      .create({
        data: {
          userId: booking.guestId,
          type: 'CHECKED_OUT',
          title: 'Check-out Completed',
          description: `Thank you for staying at ${booking.property.name}. Your checkout has been completed.`,
        },
      })
      .catch(() => null);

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
          where: { id: sb.stayInventory.id, booked: { gte: sb.units } },
          data: { booked: { decrement: sb.units }, available: { increment: sb.units } },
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
    if (property.type === 'STAY' || property.type === 'EXPERIENCE') {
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

    if (property.type === 'TRANSPORT') {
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

  // ─── Scheduled Job: Auto-Expire PENDING Holds ──────────────────────────────────

  /**
   * Runs every minute to find PENDING bookings whose 10-minute hold has expired,
   * marks them as EXPIRED, restores inventory, and syncs property status.
   */
  @Cron('*/60 * * * * *', {
    name: 'expire-pending-holds',
  })
  async handleExpiredHolds() {
    const now = new Date();

    const expiredBookings = await this.prisma.booking.findMany({
      where: {
        status: 'PENDING',
        expiresAt: { lt: now },
      },
      include: {
        stayBooking: true,
        experienceBooking: true,
        transportBooking: true,
      },
    });

    if (expiredBookings.length === 0) {
      return;
    }

    this.logger.log(
      `Found ${expiredBookings.length} expired hold(s). Processing...`,
    );

    const processed: string[] = [];
    const errored: string[] = [];

    for (const booking of expiredBookings) {
      try {
        const claimed = await this.expireHold(booking.id);

        if (claimed) {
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
          expiresAt: { lte: now },
        },
        data: { status: 'CANCELLED', expiresAt: null },
      });
      if (transition.count !== 1) return false;
      await this.restoreInventoryForBooking(tx, booking);
      await this.syncPropertyStatus(tx, booking.propertyId);
      return true;
    });
    if (expired) await this.notifications.enqueueHoldExpired(bookingId);
    return expired;
  }
}
