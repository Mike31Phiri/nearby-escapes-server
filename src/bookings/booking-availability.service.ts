import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Owns transactional capacity checks shared by individual and package bookings. */
@Injectable()
export class BookingAvailabilityService {
  async findStayInventory(
    tx: any,
    stayId: string,
    checkIn: Date,
    checkOut: Date,
    units: number,
    now: Date,
  ) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "StayInventory"
      WHERE "stayId" = ${stayId} AND "isActive" = true AND "deletedAt" IS NULL
      ORDER BY "id" FOR UPDATE
    `;
    if (!locked.length) return null;

    const inventories = await tx.stayInventory.findMany({
      where: { id: { in: locked.map(({ id }) => id) } },
      orderBy: { createdAt: 'asc' },
    });
    for (const inventory of inventories) {
      const reserved = await tx.stayBooking.aggregate({
        where: {
          stayInventoryId: inventory.id,
          checkIn: { lt: checkOut },
          checkOut: { gt: checkIn },
          booking: {
            OR: [
              { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
              { status: 'PENDING', expiresAt: { gt: now } },
            ],
          },
        },
        _sum: { units: true },
      });
      if ((reserved._sum.units ?? 0) + units <= inventory.total) return inventory;
    }
    return null;
  }

  async findTransportInventory(tx: any, transportId: string, guests: number) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "TransportInventory"
      WHERE "transportId" = ${transportId} AND "isActive" = true AND "deletedAt" IS NULL
      ORDER BY "id" FOR UPDATE
    `;
    if (!locked.length) return null;
    const inventories = await tx.transportInventory.findMany({
      where: { id: { in: locked.map(({ id }) => id) } },
      orderBy: { createdAt: 'asc' },
    });
    return inventories.find((inventory: any) => inventory.available >= guests) ?? null;
  }

  async checkExperienceCapacity(
    tx: any,
    experienceId: string,
    slotId: string,
    date: Date,
    guests: number,
    now: Date,
    eventStartForTime: (startTime: string) => Date,
  ) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ExperienceSlot"
      WHERE "experienceId" = ${experienceId} AND "isActive" = true AND "deletedAt" IS NULL
      ORDER BY "id" FOR UPDATE
    `;
    const slots = await tx.experienceSlot.findMany({
      where: { id: { in: locked.map(({ id }) => id) } },
      orderBy: { createdAt: 'asc' },
    });
    const slot = slots.find((candidate: any) => candidate.id === slotId);
    if (!slot) throw new ConflictException('The selected experience slot is not active for this experience.');
    if (eventStartForTime(slot.startTime) <= now) throw new BadRequestException('The selected experience slot must be in the future.');

    const nextDay = new Date(date.getTime() + 86400000);
    const aggregate = await tx.experienceBooking.aggregate({
      where: {
        experienceSlotId: slot.id,
        date: { gte: date, lt: nextDay },
        booking: {
          OR: [
            { status: { in: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'] } },
            { status: 'PENDING', expiresAt: { gt: now } },
          ],
        },
      },
      _sum: { guests: true },
    });
    if ((aggregate._sum.guests ?? 0) + guests > slot.maxCapacity) {
      throw new ConflictException('The selected experience slot has insufficient capacity for this date.');
    }
    return slot;
  }

  async lockPackageInventory(tx: any, inclusions: any[]) {
    const stayIds = [...new Set(inclusions.filter((item) => item.type === 'STAY' && item.stayId).map((item) => item.stayId))].sort();
    const slotIds = [...new Set(inclusions.filter((item) => item.type === 'EXPERIENCE' && item.experienceSlotId).map((item) => item.experienceSlotId))].sort();
    const transportIds = [...new Set(inclusions.filter((item) => item.type === 'TRANSPORT' && item.transportId).map((item) => item.transportId))].sort();

    if (stayIds.length) await tx.$queryRaw`SELECT "id" FROM "StayInventory" WHERE "stayId" IN (${Prisma.join(stayIds)}) AND "isActive" = true AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE`;
    if (slotIds.length) await tx.$queryRaw`SELECT "id" FROM "ExperienceSlot" WHERE "id" IN (${Prisma.join(slotIds)}) AND "isActive" = true AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE`;
    if (transportIds.length) await tx.$queryRaw`SELECT "id" FROM "TransportInventory" WHERE "transportId" IN (${Prisma.join(transportIds)}) AND "isActive" = true AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE`;
  }
}
