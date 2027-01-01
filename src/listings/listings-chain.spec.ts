import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ListingsService } from './listings.service';

describe('ListingsService host listing chain', () => {
  let prisma: any;
  let service: ListingsService;

  const host = { id: 'host-1' };
  const listing: any = {
    id: 'l1',
    type: 'STAY',
    currencyCode: 'ZMW',
    partner: { userId: 'host-1' },
    stay: { id: 'stay-1' },
    escape: { id: 'escape-1' },
    transport: {
      id: 'trans-1',
      transportTypeId: 'tt-1',
      vehicleTypeId: 'vt-1',
      originName: 'Lusaka',
      destinationName: 'Livingstone',
    },
  };

  const p2002 = () =>
    new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
    });

  beforeEach(() => {
    prisma = {
      listing: { findUnique: jest.fn().mockResolvedValue(listing), update: jest.fn() },
      roomType: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      stayInventory: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      stayRateType: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      escapeSlot: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      escapeInventory: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      escapeRateType: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      transport: { update: jest.fn() },
      transportInventory: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      transportRateType: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      vehicleType: { update: jest.fn() },
    };
    service = new ListingsService(prisma);
  });

  // ---------- shared checks ----------

  it('rejects a listing that does not exist', async () => {
    prisma.listing.findUnique.mockResolvedValue(null);
    await expect(
      service.createRoomType('missing', host, { name: 'A', maxGuests: 2, baseRate: 100 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a listing owned by another host', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, partner: { userId: 'other' } });
    await expect(
      service.createRoomType('l1', host, { name: 'A', maxGuests: 2, baseRate: 100 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects the wrong listing type for the section', async () => {
    await expect(
      service.createSlot('l1', host, { startTime: '08:00', endTime: '10:00', maxSpots: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a missing section on the listing', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, stay: null });
    await expect(
      service.createRoomType('l1', host, { name: 'A', maxGuests: 2, baseRate: 100 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  // ---------- STAY chain ----------

  it('creates a room type under the stay row and keeps status as is', async () => {
    prisma.roomType.create.mockResolvedValue({ id: 'rt-1' });
    await service.createRoomType('l1', host, { name: '  Deluxe ', maxGuests: 2, baseRate: 50000 });
    expect(prisma.roomType.create).toHaveBeenCalledWith({
      data: { stayId: 'stay-1', name: 'Deluxe', maxGuests: 2, currencyCode: 'ZMW', baseRate: 50000 },
    });
    expect(prisma.listing.update).not.toHaveBeenCalled();
  });

  it('maps a duplicate room type to 409', async () => {
    prisma.roomType.create.mockRejectedValue(p2002());
    await expect(
      service.createRoomType('l1', host, { name: 'Deluxe', maxGuests: 2, baseRate: 50000 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('patches a room type only when it belongs to the stay', async () => {
    prisma.roomType.findFirst.mockResolvedValue(null);
    await expect(
      service.updateRoomType('l1', host, 'rt-x', { name: 'New' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    prisma.roomType.findFirst.mockResolvedValue({ id: 'rt-1' });
    prisma.roomType.update.mockResolvedValue({ id: 'rt-1', name: 'New' });
    await service.updateRoomType('l1', host, 'rt-1', { name: ' New ', baseRate: 60000 });
    expect(prisma.roomType.update).toHaveBeenCalledWith({
      where: { id: 'rt-1' },
      data: { name: 'New', baseRate: 60000 },
    });
  });

  it('creates stay inventory and rejects a bad date or missing room type', async () => {
    prisma.roomType.findFirst.mockResolvedValue(null);
    await expect(
      service.createStayInventory('l1', host, { roomTypeId: 'rt-x', date: '2027-02-01', availableUnits: 2 }),
    ).rejects.toBeInstanceOf(NotFoundException);

    prisma.roomType.findFirst.mockResolvedValue({ id: 'rt-1' });
    await expect(
      service.createStayInventory('l1', host, { roomTypeId: 'rt-1', date: 'not-a-date', availableUnits: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    prisma.stayInventory.create.mockResolvedValue({ id: 'si-1' });
    await service.createStayInventory('l1', host, {
      roomTypeId: 'rt-1',
      date: '2027-02-01',
      availableUnits: 2,
      rateOverride: 45000,
    });
    expect(prisma.stayInventory.create).toHaveBeenCalledWith({
      data: {
        stayId: 'stay-1',
        roomTypeId: 'rt-1',
        date: new Date('2027-02-01'),
        availableUnits: 2,
        rateOverride: 45000,
      },
    });
  });

  it('patches stay inventory units and rate', async () => {
    prisma.stayInventory.findFirst.mockResolvedValue({ id: 'si-1' });
    prisma.stayInventory.update.mockResolvedValue({ id: 'si-1' });
    await service.updateStayInventory('l1', host, 'si-1', { availableUnits: 4, rateOverride: 0 });
    expect(prisma.stayInventory.update).toHaveBeenCalledWith({
      where: { id: 'si-1' },
      data: { availableUnits: 4, rateOverride: 0 },
    });
  });

  it('creates a stay rate type with guest tiers', async () => {
    prisma.roomType.findFirst.mockResolvedValue({ id: 'rt-1' });
    prisma.stayInventory.findFirst.mockResolvedValue({ id: 'si-1' });
    prisma.stayRateType.create.mockResolvedValue({ id: 'sr-1' });

    await service.createStayRateType('l1', host, {
      roomTypeId: 'rt-1',
      inventoryId: 'si-1',
      minGuests: 1,
      maxGuests: 2,
      baseRate: 50000,
      discountRate: 10,
      isPercent: true,
    });

    expect(prisma.stayRateType.create).toHaveBeenCalledWith({
      data: {
        stayId: 'stay-1',
        roomTypeId: 'rt-1',
        inventoryId: 'si-1',
        minGuests: 1,
        maxGuests: 2,
        baseRate: 50000,
        discountRate: 10,
        isPercent: true,
      },
    });
  });

  it('rejects a stay rate type when minGuests is above maxGuests', async () => {
    prisma.roomType.findFirst.mockResolvedValue({ id: 'rt-1' });
    await expect(
      service.createStayRateType('l1', host, { roomTypeId: 'rt-1', minGuests: 4, maxGuests: 2, baseRate: 100 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('patches a stay rate type and rejects a missing one', async () => {
    prisma.stayRateType.findFirst.mockResolvedValue(null);
    await expect(service.updateStayRateType('l1', host, 'sr-x', { baseRate: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );

    prisma.stayRateType.findFirst.mockResolvedValue({ id: 'sr-1' });
    prisma.stayRateType.update.mockResolvedValue({ id: 'sr-1' });
    await service.updateStayRateType('l1', host, 'sr-1', { minGuests: 1, maxGuests: 3, baseRate: 55000 });
    expect(prisma.stayRateType.update).toHaveBeenCalledWith({
      where: { id: 'sr-1' },
      data: { minGuests: 1, maxGuests: 3, baseRate: 55000 },
    });
  });

  // ---------- ESCAPE chain ----------

  it('creates and patches an escape slot', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'ESCAPE' });
    prisma.escapeSlot.create.mockResolvedValue({ id: 'slot-1' });
    await service.createSlot('l1', host, { startTime: ' 08:00 ', endTime: '10:00', maxSpots: 5 });
    expect(prisma.escapeSlot.create).toHaveBeenCalledWith({
      data: { escapeId: 'escape-1', startTime: '08:00', endTime: '10:00', maxSpots: 5 },
    });

    prisma.escapeSlot.findFirst.mockResolvedValue({ id: 'slot-1' });
    prisma.escapeSlot.update.mockResolvedValue({ id: 'slot-1' });
    await service.updateSlot('l1', host, 'slot-1', { maxSpots: 8 });
    expect(prisma.escapeSlot.update).toHaveBeenCalledWith({ where: { id: 'slot-1' }, data: { maxSpots: 8 } });
  });

  it('creates escape inventory under a slot and rejects a missing slot', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'ESCAPE' });
    prisma.escapeSlot.findFirst.mockResolvedValue(null);
    await expect(
      service.createEscapeInventory('l1', host, { slotId: 'slot-x', date: '2027-02-01', availableSpots: 5 }),
    ).rejects.toBeInstanceOf(NotFoundException);

    prisma.escapeSlot.findFirst.mockResolvedValue({ id: 'slot-1' });
    prisma.escapeInventory.create.mockResolvedValue({ id: 'ei-1' });
    await service.createEscapeInventory('l1', host, {
      slotId: 'slot-1',
      date: '2027-02-01',
      availableSpots: 5,
      rateOverride: 20000,
    });
    expect(prisma.escapeInventory.create).toHaveBeenCalledWith({
      data: {
        escapeId: 'escape-1',
        slotId: 'slot-1',
        date: new Date('2027-02-01'),
        availableSpots: 5,
        rateOverride: 20000,
      },
    });
  });

  it('creates and patches an escape rate type', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'ESCAPE' });
    prisma.escapeSlot.findFirst.mockResolvedValue({ id: 'slot-1' });
    prisma.escapeRateType.create.mockResolvedValue({ id: 'er-1' });
    await service.createEscapeRateType('l1', host, { slotId: 'slot-1', minGuests: 1, maxGuests: 4, baseRate: 15000 });
    expect(prisma.escapeRateType.create).toHaveBeenCalledWith({
      data: { escapeId: 'escape-1', slotId: 'slot-1', minGuests: 1, maxGuests: 4, baseRate: 15000 },
    });

    prisma.escapeRateType.findFirst.mockResolvedValue({ id: 'er-1' });
    prisma.escapeRateType.update.mockResolvedValue({ id: 'er-1' });
    await service.updateEscapeRateType('l1', host, 'er-1', { discountRate: 5, isPercent: true });
    expect(prisma.escapeRateType.update).toHaveBeenCalledWith({
      where: { id: 'er-1' },
      data: { discountRate: 5, isPercent: true },
    });
  });

  // ---------- TRANSPORT chain ----------

  it('patches transport names without touching the listing status', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'TRANSPORT' });
    prisma.transport.update.mockResolvedValue({ id: 'trans-1' });
    await service.updateTransport('l1', host, { originName: ' Lusaka ', destinationName: ' Ndola ' });
    expect(prisma.transport.update).toHaveBeenCalledWith({
      where: { id: 'trans-1' },
      data: { originName: 'Lusaka', destinationName: 'Ndola' },
    });
    expect(prisma.listing.update).not.toHaveBeenCalled();
  });

  it('patches vehicle seatCapacity on the vehicle type row', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'TRANSPORT' });
    const resolve = jest
      .spyOn(service as any, 'resolveTransportTypes')
      .mockResolvedValue({ transportType: { id: 'tt-1' }, vehicleType: { id: 'vt-9' } });
    prisma.transport.update.mockResolvedValue({ id: 'trans-1' });

    await service.updateTransport('l1', host, { vehicleTypeName: 'Coach', seatCapacity: 40 });

    expect(resolve).toHaveBeenCalledWith({
      transportTypeId: 'tt-1',
      transportTypeName: undefined,
      vehicleTypeId: undefined,
      vehicleTypeName: 'Coach',
      seatCapacity: 40,
      originName: 'Lusaka',
      destinationName: 'Livingstone',
    });
    expect(prisma.vehicleType.update).toHaveBeenCalledWith({
      where: { id: 'vt-9' },
      data: { seatCapacity: 40 },
    });
    expect(prisma.transport.update).toHaveBeenCalledWith({
      where: { id: 'trans-1' },
      data: { transportTypeId: 'tt-1', vehicleTypeId: 'vt-9' },
    });
  });

  it('creates and patches transport inventory', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'TRANSPORT' });
    prisma.transportInventory.create.mockResolvedValue({ id: 'ti-1' });
    await service.createTransportInventory('l1', host, {
      departureDatetime: '2027-02-01T08:00:00.000Z',
      availableSeats: 40,
    });
    expect(prisma.transportInventory.create).toHaveBeenCalledWith({
      data: {
        transportId: 'trans-1',
        transportTypeId: 'tt-1',
        vehicleTypeId: 'vt-1',
        departureDatetime: new Date('2027-02-01T08:00:00.000Z'),
        availableSeats: 40,
      },
    });

    prisma.transportInventory.findFirst.mockResolvedValue({ id: 'ti-1' });
    prisma.transportInventory.update.mockResolvedValue({ id: 'ti-1' });
    await service.updateTransportInventory('l1', host, 'ti-1', { availableSeats: 30 });
    expect(prisma.transportInventory.update).toHaveBeenCalledWith({
      where: { id: 'ti-1' },
      data: { availableSeats: 30 },
    });
  });

  it('creates and patches a transport rate type', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'TRANSPORT' });
    prisma.transportInventory.findFirst.mockResolvedValue({ id: 'ti-1' });
    prisma.transportRateType.create.mockResolvedValue({ id: 'tr-1' });
    await service.createTransportRateType('l1', host, {
      inventoryId: 'ti-1',
      minGuests: 1,
      maxGuests: 1,
      baseRate: 12000,
    });
    expect(prisma.transportRateType.create).toHaveBeenCalledWith({
      data: {
        transportId: 'trans-1',
        transportTypeId: 'tt-1',
        vehicleTypeId: 'vt-1',
        inventoryId: 'ti-1',
        minGuests: 1,
        maxGuests: 1,
        baseRate: 12000,
      },
    });

    prisma.transportRateType.findFirst.mockResolvedValue({ id: 'tr-1' });
    prisma.transportRateType.update.mockResolvedValue({ id: 'tr-1' });
    await service.updateTransportRateType('l1', host, 'tr-1', { baseRate: 13000 });
    expect(prisma.transportRateType.update).toHaveBeenCalledWith({
      where: { id: 'tr-1' },
      data: { baseRate: 13000 },
    });
  });

  it('rejects a transport rate type for an inventory row on another transport', async () => {
    prisma.listing.findUnique.mockResolvedValue({ ...listing, type: 'TRANSPORT' });
    prisma.transportInventory.findFirst.mockResolvedValue(null);
    await expect(
      service.createTransportRateType('l1', host, { inventoryId: 'ti-x', minGuests: 1, maxGuests: 1, baseRate: 100 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
