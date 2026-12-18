import { BadRequestException, ConflictException } from '@nestjs/common';
import { BookingAvailabilityService } from './booking-availability.service';

describe('BookingAvailabilityService', () => {
  let service: BookingAvailabilityService;
  let tx: any;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'inventory1' }]),
      stayInventory: { findMany: jest.fn().mockResolvedValue([{ id: 'inventory1', total: 3, available: 3 }]) },
      stayBooking: { aggregate: jest.fn().mockResolvedValue({ _sum: { units: 1 } }) },
      transportInventory: { findMany: jest.fn().mockResolvedValue([{ id: 'transportInventory1', available: 4 }]) },
      experienceSlot: { findMany: jest.fn().mockResolvedValue([{ id: 'slot1', startTime: '15:00', maxCapacity: 5 }]) },
      experienceBooking: { aggregate: jest.fn().mockResolvedValue({ _sum: { guests: 1 } }) },
    };
    service = new BookingAvailabilityService();
  });

  it('locks and finds stay inventory with enough overlapping capacity', async () => {
    await expect(service.findStayInventory(tx, 's1', new Date('2026-12-20'), new Date('2026-12-22'), 2, new Date())).resolves.toMatchObject({ id: 'inventory1' });
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.findStayInventory(tx, 's1', new Date(), new Date(), 1, new Date())).resolves.toBeNull();
    tx.$queryRaw.mockResolvedValueOnce([{ id: 'inventory1' }]);
    tx.stayBooking.aggregate.mockResolvedValueOnce({ _sum: { units: 3 } });
    await expect(service.findStayInventory(tx, 's1', new Date(), new Date(), 1, new Date())).resolves.toBeNull();
  });

  it('locks transport capacity and identifies an available inventory record', async () => {
    await expect(service.findTransportInventory(tx, 't1', 4)).resolves.toMatchObject({ id: 'transportInventory1' });
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.findTransportInventory(tx, 't1', 1)).resolves.toBeNull();
  });

  it('checks future experience slot capacity and rejects unavailable or full slots', async () => {
    const eventStart = (time: string) => new Date(`2026-12-19T${time}:00Z`);
    const now = new Date('2026-12-18T08:00:00Z');
    const date = new Date('2026-12-19T00:00:00Z');
    await expect(service.checkExperienceCapacity(tx, 'e1', 'slot1', date, 2, now, eventStart)).resolves.toMatchObject({ id: 'slot1' });
    tx.experienceBooking.aggregate.mockResolvedValueOnce({ _sum: { guests: 4 } });
    await expect(service.checkExperienceCapacity(tx, 'e1', 'slot1', date, 2, now, eventStart)).rejects.toBeInstanceOf(ConflictException);
    tx.experienceSlot.findMany.mockResolvedValueOnce([]);
    await expect(service.checkExperienceCapacity(tx, 'e1', 'missing', date, 1, now, eventStart)).rejects.toBeInstanceOf(ConflictException);
    tx.experienceSlot.findMany.mockResolvedValueOnce([{ id: 'slot1', startTime: '07:00', maxCapacity: 5 }]);
    await expect(service.checkExperienceCapacity(tx, 'e1', 'slot1', date, 1, now, () => now)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('locks unique package inventory rows in a stable order', async () => {
    await service.lockPackageInventory(tx, [
      { type: 'STAY', stayId: 's2' }, { type: 'STAY', stayId: 's1' }, { type: 'STAY', stayId: 's1' },
      { type: 'EXPERIENCE', experienceSlotId: 'slot1' }, { type: 'TRANSPORT', transportId: 't1' },
    ]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    await service.lockPackageInventory(tx, []);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
  });
});
