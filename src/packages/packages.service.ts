import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Cron } from '@nestjs/schedule';
import { PackageInclusionType, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  PACKAGE_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
  PACKAGE_CONFIRMED_NOTIFICATION_JOB,
  PACKAGE_HOLD_EXPIRED_JOB,
  PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';
import { BookPackageDto, CreatePackageDto, PackageInclusionInputDto, UpdatePackageDto } from './dto/packages.dto';
import { BookingsService } from '../bookings/bookings.service';
import { pickRateRule, stayNights } from '../listings/pricing.util';

const PACKAGE_BOOKING_LOCK_KEY = 94721531;
const PAYMENT_HOLD_MS = 10 * 60 * 1000;
const LUSAKA_OFFSET = '+02:00';

/** Coordinates package booking workflows using shared booking capacity checks. */
@Injectable()
export class PackagesService {
  private readonly logger = new Logger(PackagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(PACKAGE_EVENTS_QUEUE) private readonly packageQueue: Queue,
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private readonly notificationQueue: Queue,
    @InjectQueue(RECEIPT_EVENTS_QUEUE)
    private readonly receiptQueue: Queue,
    private readonly availability: BookingsService,
  ) {}

  async listPublished() {
    const packages = await this.prisma.package.findMany({
      where: { status: 'PUBLISHED', deletedAt: null },
      include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } },
      orderBy: { publishedAt: 'desc' },
    });
    return packages.map((item) => this.toPublicPackage(item));
  }

  async findPublished(id: string) {
    return this.toPublicPackage(await this.loadPublished(id));
  }

  private async loadPublished(id: string) {
    const item = await this.prisma.package.findFirst({
      where: {
        deletedAt: null,
        status: 'PUBLISHED',
        OR: [{ id: id }, { slug: id }],
      },
      include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } },
    });
    if (!item) throw new NotFoundException('Package not found');
    return item;
  }

  async create(adminId: string, dto: CreatePackageDto) {
    const listing = await this.prisma.listing.findUnique({
      where: { id: dto.listingId },
      select: { id: true },
    });
    if (!listing) throw new BadRequestException('Listing not found.');
    const inclusions = await this.validateInclusions(dto.inclusions);
    this.assertPayoutAllocations(dto.pricePerGuestNgwee, dto.inclusions);
    const slug = this.slugify(dto.title);

    return this.prisma.package.create({
      data: {
        slug,
        title: dto.title.trim(),
        description: dto.description.trim(),
        overview: dto.overview,
        imageUrl: dto.imageUrl,
        pricePerGuest: dto.pricePerGuestNgwee,
        currency: dto.currency || 'ZMW',
        createdById: adminId,
        listingId: dto.listingId,
        inclusions: { create: inclusions },
      },
      include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } },
    });
  }

  async update(id: string, dto: UpdatePackageDto) {
    const current = await this.prisma.package.findFirst({
      where: { id, deletedAt: null },
      include: { inclusions: true },
    });
    if (!current) throw new NotFoundException('Package not found');
    if (current.status === 'PUBLISHED') {
      throw new ConflictException('Unpublish the package before editing its itinerary or price.');
    }

    const inclusions = dto.inclusions
      ? await this.validateInclusions(dto.inclusions)
      : undefined;
    const pricePerGuest = dto.pricePerGuestNgwee ?? current.pricePerGuest;
    this.assertPayoutAllocations(
      pricePerGuest,
      dto.inclusions ?? current.inclusions,
    );

    return this.prisma.$transaction(async (tx) => {
      return tx.package.update({
        where: { id },
        data: {
          listingId: dto.listingId,
          title: dto.title?.trim(),
          slug: dto.title ? this.slugify(dto.title) : undefined,
          description: dto.description?.trim(),
          overview: dto.overview,
          imageUrl: dto.imageUrl,
          pricePerGuest: dto.pricePerGuestNgwee,
          currency: dto.currency,
          ...(inclusions
            ? { inclusions: { deleteMany: {}, create: inclusions } }
            : {}),
        },
        include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } },
      });
    });
  }

  async publish(id: string) {
    const pkg = await this.prisma.package.findFirst({
      where: { id, deletedAt: null },
      include: { inclusions: true },
    });
    if (!pkg) throw new NotFoundException('Package not found');
    if (pkg.inclusions.length < 2) throw new BadRequestException('A package needs at least two inclusions.');
    this.assertPayoutAllocations(pkg.pricePerGuest, pkg.inclusions);
    return this.prisma.package.update({
      where: { id },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
    });
  }

  async unpublish(id: string) {
    const pkg = await this.prisma.package.findFirst({ where: { id, deletedAt: null } });
    if (!pkg) throw new NotFoundException('Package not found');
    return this.prisma.package.update({ where: { id }, data: { status: 'INACTIVE' } });
  }

  async remove(id: string) {
    const pkg = await this.prisma.package.findFirst({
      where: { id, deletedAt: null },
      include: { bookings: { where: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } }, select: { id: true } } },
    });
    if (!pkg) throw new NotFoundException('Package not found');
    if (pkg.bookings.length) throw new ConflictException('A package with active bookings cannot be deleted.');
    await this.prisma.package.update({ where: { id }, data: { deletedAt: new Date(), status: 'INACTIVE' } });
    return { id, deleted: true };
  }

  async book(userId: string | undefined, packageIdOrSlug: string, dto: BookPackageDto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.startDate)) {
      throw new BadRequestException('startDate must be a date-only value (YYYY-MM-DD).');
    }
    const start = new Date(`${dto.startDate}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== dto.startDate) {
      throw new BadRequestException('A valid package startDate is required.');
    }

    const pkg = await this.loadPublished(packageIdOrSlug);
    if (pkg.inclusions.length < 2) throw new ConflictException('This package has no complete itinerary.');
    const highestOffset = Math.max(...pkg.inclusions.map((i) => i.dayOffset));
    const now = new Date();
    if (new Date(`${this.addDays(dto.startDate, highestOffset)}T00:00:00.000${LUSAKA_OFFSET}`) <= now) {
      throw new BadRequestException('The package itinerary must start in the future.');
    }

    let guest = userId ? await this.prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!guest) {
      const email = dto.customerEmail?.trim().toLowerCase();
      if (!email) throw new BadRequestException('customerEmail is required for a guest booking.');
      guest = await this.prisma.user.findUnique({ where: { email } });
      if (!guest) {
        guest = await this.prisma.user.create({
          data: {
            email,
            name: dto.customerName?.trim() || 'Guest',
            phone: dto.customerPhone?.trim() || '',
            role: 'GUEST',
            password: '',
          },
        });
      }
    }
    if (guest.role === 'HOST' && pkg.inclusions.some((item: any) => item.property?.partner?.userId === guest!.id)) {
      throw new BadRequestException('A host cannot book their own property through a package.');
    }

    const expiresAt = new Date(now.getTime() + PAYMENT_HOLD_MS);
    const packageAmount = pkg.pricePerGuest * dto.guests;
    const booking = await this.prisma.$transaction(async (tx) => {
      await this.availability.lockPackageInventory(tx, pkg.inclusions);
      const referenceYear = now.getFullYear();
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${PACKAGE_BOOKING_LOCK_KEY})`;
      const packageCount = await tx.packageBooking.count();
      const packageRef = `NEP-${referenceYear}-${String(packageCount + 1).padStart(6, '0')}`;

      const root = await tx.packageBooking.create({
        data: {
          bookingRef: packageRef,
          packageId: pkg.id,
          guestId: guest!.id,
          guests: dto.guests,
          startDate: start,
          amount: packageAmount,
          currency: pkg.currency,
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          expiresAt,
          customerName: dto.customerName?.trim() || guest!.name || 'Guest',
          customerPhone: dto.customerPhone?.trim() || guest!.phone || '',
          customerEmail: dto.customerEmail?.trim() || guest!.email,
        },
      });

      const orderedInclusions = [...pkg.inclusions].sort((a, b) => a.sortOrder - b.sortOrder);
      for (let index = 0; index < orderedInclusions.length; index++) {
        const inclusion = orderedInclusions[index];
        const property = inclusion.property;
        const currentListing = await tx.listing.findFirst({
          where: { id: property.id, status: 'ACTIVE' },
          select: { id: true, partner: { select: { userId: true } } },
        });
        if (!currentListing) throw new ConflictException(`The included listing ${inclusion.title} is no longer bookable.`);
        const itemDate = this.addDays(dto.startDate, inclusion.dayOffset);
        const componentAmount = inclusion.hostPayoutPerGuest * dto.guests;
        const componentRef = `${packageRef}-${String(index + 1).padStart(2, '0')}`;
        const data: Prisma.BookingCreateInput = {
          bookingRef: componentRef,
          property: { connect: { id: property.id } },
          guest: { connect: { id: guest!.id } },
          host: { connect: { id: currentListing.partner.userId } },
          type: inclusion.type as any,
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          amount: componentAmount,
          currency: pkg.currency,
          expiresAt,
          customerName: dto.customerName?.trim() || guest!.name || 'Guest',
          customerPhone: dto.customerPhone?.trim() || guest!.phone || '',
          customerEmail: dto.customerEmail?.trim() || guest!.email,
          packageBooking: { connect: { id: root.id } },
          packageInclusion: { connect: { id: inclusion.id } },
        };

        if (inclusion.type === 'STAY') {
          const stay = inclusion.stay;
          const nights = inclusion.nights;
          const units = inclusion.units;
          if (!stay || !nights || nights < 1) throw new BadRequestException('Stay inclusions need a stay unit and number of nights.');
          const activeStay = await tx.stay.findUnique({
            where: { id: stay.id },
            include: { roomTypes: true },
          });
          if (!activeStay) throw new ConflictException(`The included stay ${inclusion.title} is no longer active.`);
          if (inclusion.maxGuestsPerUnit && dto.guests > inclusion.maxGuestsPerUnit * units) {
            throw new ConflictException(`The included stay ${inclusion.title} cannot accommodate ${dto.guests} guests.`);
          }
          const room = activeStay.roomTypes.find((candidate: any) =>
            inclusion.maxGuestsPerUnit
              ? dto.guests <= Math.min(inclusion.maxGuestsPerUnit, candidate.maxGuests) * units
              : dto.guests <= candidate.maxGuests * units,
          );
          if (!room) throw new ConflictException(`The included stay ${inclusion.title} has no room for ${dto.guests} guests.`);
          const checkIn = new Date(`${itemDate}T14:00:00.000${LUSAKA_OFFSET}`);
          const checkOutDate = this.addDays(itemDate, nights);
          const checkOut = new Date(`${checkOutDate}T10:30:00.000${LUSAKA_OFFSET}`);
          const nightList = stayNights(itemDate, checkOutDate);
          let firstInventoryId: string | null = null;
          for (const night of nightList) {
            const day = new Date(`${night}T00:00:00.000Z`);
            const inv = await tx.stayInventory.findUnique({
              where: { roomTypeId_date: { roomTypeId: room.id, date: day } },
            });
            if (!inv || inv.availableUnits < units) {
              throw new ConflictException(`The included stay ${inclusion.title} is not available for the selected dates.`);
            }
            const held = await tx.stayInventory.updateMany({
              where: { id: inv.id, availableUnits: { gte: units } },
              data: { availableUnits: { decrement: units } },
            });
            if (held.count !== 1) {
              throw new ConflictException(`The included stay ${inclusion.title} was just booked out.`);
            }
            if (!firstInventoryId) firstInventoryId = inv.id;
          }
          if (!firstInventoryId) throw new ConflictException(`The included stay ${inclusion.title} needs at least one night.`);
          data.stayBooking = { create: { stayId: stay.id, stayInventoryId: firstInventoryId, checkIn, checkOut, guests: dto.guests, units } };
        } else if (inclusion.type === 'EXPERIENCE') {
          const exp = inclusion.experience;
          if (!exp || !inclusion.experienceSlot) throw new BadRequestException('Experience inclusions need an experience and a selected slot.');
          const slot = await tx.escapeSlot.findFirst({
            where: { id: inclusion.experienceSlot.id, escapeId: exp.id },
          });
          if (!slot) throw new ConflictException(`The included escape ${inclusion.title} or its slot is no longer active.`);
          const dayStart = new Date(`${itemDate}T00:00:00.000Z`);
          const escapeInv = await tx.escapeInventory.findUnique({
            where: { slotId_date: { slotId: slot.id, date: dayStart } },
          });
          if (!escapeInv || escapeInv.availableSpots < dto.guests) {
            throw new ConflictException(`The included escape ${inclusion.title} does not have enough spots.`);
          }
          const heldSpots = await tx.escapeInventory.updateMany({
            where: { id: escapeInv.id, availableSpots: { gte: dto.guests } },
            data: { availableSpots: { decrement: dto.guests } },
          });
          if (heldSpots.count !== 1) throw new ConflictException(`The included escape ${inclusion.title} was just booked out.`);
          const escapeRule = pickRateRule((exp as any).rateTypes ?? [], dto.guests, escapeInv.id);
          const escapeRate = escapeRule?.baseRate ?? escapeInv.rateOverride ?? 0;
          data.experienceBooking = { create: { experienceId: exp.id, experienceSlotId: slot.id, date: dayStart, guests: dto.guests, ratePerGuest: escapeRate } };
        } else {
          const transport = inclusion.transport;
          if (!transport) throw new BadRequestException('Transport inclusions need a transport service.');
          const dayStart = new Date(`${itemDate}T00:00:00.000Z`);
          const dayEnd = new Date(dayStart.getTime() + 86400000);
          const inventory = await tx.transportInventory.findFirst({
            where: { transportId: transport.id, departureDatetime: { gte: dayStart, lt: dayEnd } },
            orderBy: { departureDatetime: 'asc' },
          });
          if (!inventory || inventory.availableSeats < dto.guests) {
            throw new ConflictException(`The included transport ${inclusion.title} does not have enough capacity.`);
          }
          const held = await tx.transportInventory.updateMany({
            where: { id: inventory.id, availableSeats: { gte: dto.guests } },
            data: { availableSeats: { decrement: dto.guests } },
          });
          if (held.count !== 1) throw new ConflictException(`The included transport ${inclusion.title} was just booked out.`);
          data.transportBooking = { create: { transportId: transport.id, transportInventoryId: inventory.id, date: inventory.departureDatetime, seats: dto.guests } };
        }

        await tx.booking.create({ data });
      }

      await tx.packagePayment.create({
        data: { packageBookingId: root.id, userId: guest!.id, amount: packageAmount, status: 'UNPAID', provider: 'DPO' },
      });
      return tx.packageBooking.findUniqueOrThrow({
        where: { id: root.id },
        include: {
          package: { include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } } },
          guest: true,
          bookings: { include: { property: true, stayBooking: true, experienceBooking: true, transportBooking: true } },
          payment: true,
          invoice: true,
        },
      });
    });

    await this.packageQueue.add(
      PACKAGE_HOLD_EXPIRED_JOB,
      { packageBookingId: booking.id },
      { jobId: `package-hold-expiry-${booking.id}`, delay: Math.max(0, expiresAt.getTime() - Date.now()) },
    ).catch(() => undefined);
    return this.toPackageBookingResponse(booking);
  }

  async findBooking(bookingRef: string, userId: string, role: string) {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { bookingRef },
      include: {
        package: { include: { inclusions: { orderBy: { sortOrder: 'asc' }, include: this.inclusionDetails() } } },
        guest: { select: { id: true, name: true, email: true, phone: true } },
        payment: true,
        invoice: true,
        bookings: {
          include: {
            property: true,
            stayBooking: true,
            experienceBooking: true,
            transportBooking: true,
            payout: true,
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Package booking not found');
    const isPackageHost = booking.bookings.some((item) => item.hostId === userId);
    if (booking.guestId !== userId && !isPackageHost && !['ADMIN', 'SUPER_ADMIN'].includes(role)) {
      throw new NotFoundException('Package booking not found');
    }
    return this.toPackageBookingResponse(booking);
  }

  async releaseHold(bookingRef: string, userId: string) {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { bookingRef },
      include: {
        bookings: {
          include: {
            stayBooking: { include: { stayInventory: true } },
            experienceBooking: true,
            transportBooking: true,
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Package booking not found');
    if (booking.guestId !== userId) throw new NotFoundException('Package booking not found');
    if (booking.status !== 'PENDING') throw new BadRequestException('Only a pending package hold can be released.');

    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.packageBooking.updateMany({
        where: { id: booking.id, status: 'PENDING' },
        data: { status: 'CANCELLED', expiresAt: null },
      });
      if (changed.count !== 1) throw new ConflictException('The package hold has already changed status.');
      for (const child of booking.bookings) {
        await this.restoreChildInventory(tx, child);
      }
      await tx.booking.updateMany({
        where: { packageBookingId: booking.id, status: 'PENDING' },
        data: { status: 'CANCELLED', expiresAt: null },
      });
    });
    return { success: true, message: 'Package hold released and all inclusions reopened.' };
  }

  async expireHold(packageBookingId: string): Promise<boolean> {
    const now = new Date();
    const expired = await this.prisma.$transaction(async (tx) => {
      const transition = await tx.packageBooking.updateMany({
        where: { id: packageBookingId, status: 'PENDING', expiresAt: { lte: now } },
        data: { status: 'CANCELLED', expiresAt: null },
      });
      if (transition.count !== 1) return false;
      const children = await tx.booking.findMany({
        where: { packageBookingId, status: 'PENDING' },
        include: {
          stayBooking: { include: { stayInventory: true } },
          experienceBooking: true,
          transportBooking: true,
        },
      });
      for (const child of children) {
        await this.restoreChildInventory(tx, child);
      }
      await tx.booking.updateMany({
        where: { packageBookingId, status: 'PENDING' },
        data: { status: 'CANCELLED', expiresAt: null },
      });
      return true;
    });
    if (expired) {
      await this.notificationQueue.add(
        PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
        { packageBookingId },
        { jobId: `package-hold-expired-notification-${packageBookingId}` },
      );
    }
    return expired;
  }

  /** Gives back the inventory held by one package child booking. */
  private async restoreChildInventory(tx: any, child: any): Promise<void> {
    if (child.stayBooking) {
      const sb = child.stayBooking;
      const roomTypeId = sb.stayInventory?.roomTypeId;
      if (!roomTypeId) return;
      const nights = stayNights(
        sb.checkIn.toISOString().slice(0, 10),
        sb.checkOut.toISOString().slice(0, 10),
      );
      if (!nights.length) return;
      await tx.stayInventory.updateMany({
        where: {
          stayId: sb.stayId,
          roomTypeId,
          date: {
            in: nights.map((night) => new Date(`${night}T00:00:00.000Z`)),
          },
        },
        data: { availableUnits: { increment: sb.units ?? 1 } },
      });
    } else if (child.experienceBooking) {
      const eb = child.experienceBooking;
      await tx.escapeInventory.updateMany({
        where: {
          escapeId: eb.experienceId,
          slotId: eb.experienceSlotId,
          date: eb.date,
        },
        data: { availableSpots: { increment: eb.guests } },
      });
    } else if (child.transportBooking) {
      const tb = child.transportBooking;
      await tx.transportInventory.updateMany({
        where: { id: tb.transportInventoryId },
        data: { availableSeats: { increment: tb.seats } },
      });
    }
  }

  @Cron('*/60 * * * * *', { name: 'expire-pending-package-holds' })
  async expireOverdueHolds() {
    const expired = await this.prisma.packageBooking.findMany({
      where: { status: 'PENDING', expiresAt: { lte: new Date() } },
      select: { id: true },
      take: 100,
    });
    for (const booking of expired) await this.expireHold(booking.id);
  }

  /**
   * Confirms one paid package booking and its component bookings. The payment
   * worker adds the job after it writes the payment row. This worker writes the
   * package booking row, then adds one notification job and one receipt job.
   */
  async confirmPaid(packageBookingId: string, paidAt: Date): Promise<void> {
    const booking = await this.prisma.packageBooking.findUnique({
      where: { id: packageBookingId },
      select: {
        bookingRef: true,
        guestId: true,
        status: true,
        paymentStatus: true,
      },
    });
    if (!booking) return;

    const confirmed = await this.prisma.$transaction(async (tx) => {
      const transition = await tx.packageBooking.updateMany({
        where: { id: packageBookingId, status: 'PENDING', expiresAt: { gt: paidAt } },
        data: { status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null },
      });
      if (transition.count !== 1) return false;
      const expectedItems = await tx.booking.count({ where: { packageBookingId } });
      const confirmedItems = await tx.booking.updateMany({
        where: { packageBookingId, status: 'PENDING', expiresAt: { gt: paidAt } },
        data: { status: 'CONFIRMED', paymentStatus: 'PAID', expiresAt: null },
      });
      if (confirmedItems.count !== expectedItems) {
        throw new ConflictException('Not all package inclusions could be confirmed atomically.');
      }
      return true;
    });

    if (confirmed) {
      await this.notificationQueue.add(
        PACKAGE_CONFIRMED_NOTIFICATION_JOB,
        {
          packageBookingId,
          bookingRef: booking.bookingRef,
          guestId: booking.guestId,
        },
        { jobId: `package-confirmed-notification-${packageBookingId}` },
      );
      await this.receiptQueue.add(
        PACKAGE_RECEIPT_GENERATION_JOB,
        { packageBookingId, bookingRef: booking.bookingRef },
        { jobId: `package-receipt-${packageBookingId}` },
      );
      return;
    }

    if (booking.status === 'CONFIRMED' && booking.paymentStatus === 'PAID') {
      return;
    }

    this.logger.error(
      `Payment for package booking ${booking.bookingRef} arrived after the hold closed; it needs refund or reconciliation.`,
    );
    await this.notificationQueue.add(
      PACKAGE_PAYMENT_LATE_JOB,
      { packageBookingId },
      { jobId: `package-late-payment-${packageBookingId}` },
    );
  }

  private async validateInclusions(items: PackageInclusionInputDto[]) {
    const propertyIds = new Set(items.map((item) => item.propertyId));
    if (propertyIds.size < 2) throw new BadRequestException('A package must include at least two different listings.');
    const normalized: Prisma.PackageInclusionCreateWithoutPackageInput[] = [];
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const property = await this.prisma.listing.findFirst({
        where: { id: item.propertyId, status: 'ACTIVE' },
        select: { id: true, type: true },
      });
      const expectedType = item.type === 'EXPERIENCE' ? 'ESCAPE' : item.type;
      if (!property || property.type !== expectedType) throw new BadRequestException(`Listing ${item.propertyId} is not an active ${item.type.toLowerCase()} listing.`);
      const refs = [item.stayId, item.experienceId, item.transportId].filter(Boolean).length;
      if (refs !== 1 || (item.type === 'EXPERIENCE') !== Boolean(item.experienceSlotId)) {
        throw new BadRequestException(`Inclusion ${index + 1} must reference exactly one matching bookable unit${item.type === 'EXPERIENCE' ? ' and slot' : ''}.`);
      }
      const shared = {
        property: { connect: { id: property.id } },
        type: item.type,
        title: item.title.trim(),
        details: item.details,
        dayOffset: item.dayOffset,
        hostPayoutPerGuest: item.hostPayoutPerGuestNgwee,
        sortOrder: index,
      };
      if (item.type === 'STAY') {
        if (!item.stayId || !item.nights || !item.maxGuestsPerUnit) throw new BadRequestException('Stay inclusions require stayId, nights, and maxGuestsPerUnit.');
        const stay = await this.prisma.stay.findFirst({ where: { id: item.stayId, listingId: item.propertyId }, select: { id: true } });
        if (!stay) throw new BadRequestException(`Stay unit ${item.stayId} is not active on the selected property.`);
        normalized.push({ ...shared, stay: { connect: { id: stay.id } }, nights: item.nights, units: item.units ?? 1, maxGuestsPerUnit: item.maxGuestsPerUnit });
      } else if (item.type === 'EXPERIENCE') {
        if (!item.experienceId || !item.experienceSlotId) throw new BadRequestException('Experience inclusions require an experience and slot.');
        const exp = await this.prisma.escape.findFirst({ where: { id: item.experienceId, listingId: item.propertyId }, select: { id: true } });
        const slot = await this.prisma.escapeSlot.findFirst({ where: { id: item.experienceSlotId, escapeId: item.experienceId }, select: { id: true } });
        if (!exp || !slot) throw new BadRequestException('The selected experience or slot is not active on the selected property.');
        normalized.push({ ...shared, experience: { connect: { id: exp.id } }, experienceSlot: { connect: { id: slot.id } } });
      } else {
        if (!item.transportId) throw new BadRequestException('Transport inclusions require transportId.');
        const transport = await this.prisma.transport.findFirst({ where: { id: item.transportId, listingId: item.propertyId }, select: { id: true } });
        if (!transport) throw new BadRequestException(`Transport ${item.transportId} is not active on the selected property.`);
        normalized.push({ ...shared, transport: { connect: { id: transport.id } } });
      }
    }
    return normalized;
  }

  private assertPayoutAllocations(pricePerGuest: number, inclusions: Array<{ hostPayoutPerGuestNgwee?: number; hostPayoutPerGuest?: number }>) {
    const payoutTotal = inclusions.reduce((sum, item) => sum + (item.hostPayoutPerGuestNgwee ?? item.hostPayoutPerGuest ?? 0), 0);
    if (payoutTotal > pricePerGuest) throw new BadRequestException('Host payout allocations cannot exceed the package price per guest.');
  }

  private inclusionDetails() {
    return {
      property: {
        include: {
          partner: { include: { user: { select: { id: true, name: true } } } },
        },
      },
      stay: true,
      experience: { include: { rateTypes: true } },
      experienceSlot: true,
      transport: { include: { transportType: true, vehicleType: true, rateTypes: true } },
    };
  }

  private toPublicPackage(pkg: any) {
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
      inclusions: (pkg.inclusions || []).map((inclusion: any) => {
        const property = inclusion.property;
        const selectedUnit = inclusion.stay || inclusion.experience || inclusion.transport;
        return {
          id: inclusion.id,
          type: inclusion.type.toLowerCase(),
          title: inclusion.title,
          details: inclusion.details,
          dayOffset: inclusion.dayOffset,
          nights: inclusion.nights,
          units: inclusion.type === 'STAY' ? inclusion.units : undefined,
          property: {
            id: property.id,
            name: property.title,
            description: '',
            location: property.city,
            type: property.type.toLowerCase(),
            coverImage: null,
          },
          unit: selectedUnit
            ? {
                id: selectedUnit.id,
                name: inclusion.title,
                description: null,
                ...(inclusion.experienceSlot
                  ? {
                      slot: {
                        id: inclusion.experienceSlot.id,
                        label: `${inclusion.experienceSlot.startTime} - ${inclusion.experienceSlot.endTime}`,
                        startTime: inclusion.experienceSlot.startTime,
                        endTime: inclusion.experienceSlot.endTime,
                      },
                    }
                  : {}),
              }
            : null,
        };
      }),
    };
  }

  private toPackageBookingResponse(booking: any) {
    return {
      id: booking.id,
      bookingRef: booking.bookingRef,
      guests: booking.guests,
      startDate: booking.startDate,
      amount: booking.amount,
      currency: booking.currency,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      expiresAt: booking.expiresAt,
      customerName: booking.customerName,
      createdAt: booking.createdAt,
      package: this.toPublicPackage(booking.package),
      guest: booking.guest,
      payment: booking.payment
        ? {
            amount: booking.payment.amount,
            status: booking.payment.status,
            method: booking.payment.method,
            paidAt: booking.payment.paidAt,
          }
        : null,
      invoice: booking.invoice
        ? {
            invoiceNumber: booking.invoice.invoiceNumber,
            invoiceUrl: booking.invoice.invoiceUrl,
            status: booking.invoice.status,
          }
        : null,
      inclusions: booking.bookings.map((item: any) => ({
        id: item.id,
        bookingRef: item.bookingRef,
        type: item.type.toLowerCase(),
        status: item.status,
        property: { id: item.property.id, name: item.property.title },
        checkIn: item.stayBooking?.checkIn || null,
        checkOut: item.stayBooking?.checkOut || null,
        date: item.experienceBooking?.date || item.transportBooking?.date || null,
        guests:
          item.stayBooking?.guests ??
          item.experienceBooking?.guests ??
          item.transportBooking?.seats ??
          booking.guests,
        invoiceVerifiedAt: item.packageInvoiceVerifiedAt,
      })),
    };
  }

  private addDays(dateOnly: string, days: number) {
    const date = new Date(`${dateOnly}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  private slugify(value: string) {
    const suffix = Math.random().toString(36).slice(2, 7);
    return `${value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${suffix}`;
  }
}
