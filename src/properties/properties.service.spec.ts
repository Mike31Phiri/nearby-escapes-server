import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PropertyStatus } from '@prisma/client';
import { PropertiesService, toTagSlug } from './properties.service';

describe('PropertiesService', () => {
  let prisma: any;
  let uploads: any;
  let scanner: any;
  let service: PropertiesService;

  beforeEach(() => {
    prisma = {
      property: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), findFirst: jest.fn(), count: jest.fn().mockResolvedValue(0), update: jest.fn(), create: jest.fn() },
      user: { findUnique: jest.fn() },
      stay: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      experience: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      transport: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      propertyPolicy: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
      propertyTag: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), create: jest.fn(), delete: jest.fn(), deleteMany: jest.fn() },
      propertyRecommendation: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), create: jest.fn(), delete: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
      mediaAsset: { findMany: jest.fn().mockResolvedValue([]) },
      propertyRule: { deleteMany: jest.fn(), createMany: jest.fn() },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    const modelMethods = ['findUnique', 'findFirst', 'findMany', 'create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert', 'count', 'aggregate'];
    for (const modelName of ['stayInventory', 'transportInventory', 'experienceSlot', 'experiencePriceTier', 'experienceBooking', 'propertyImage', 'propertyAmenity']) {
      prisma[modelName] = Object.fromEntries(modelMethods.map((method) => [method, jest.fn()]));
    }
    for (const modelName of ['property', 'stay', 'experience', 'transport', 'user', 'propertyPolicy', 'propertyTag', 'propertyRecommendation', 'propertyImage', 'propertyAmenity', 'propertyRule', 'stayInventory', 'transportInventory', 'experienceSlot', 'experiencePriceTier', 'experienceBooking']) {
      const model = prisma[modelName];
      for (const method of modelMethods) model[method] ||= jest.fn();
      model.findMany.mockResolvedValue([]);
      model.findFirst.mockResolvedValue(null);
      model.findUnique.mockImplementation(async () => {
        if (modelName === 'property') return property();
        if (modelName === 'user') return { role: 'CUSTOMER' };
        if (modelName === 'stay' || modelName === 'experience' || modelName === 'transport') return { id: 'unit1', property: { hostId: 'h1' }, priceTiers: [] };
        if (modelName === 'propertyPolicy') return { id: 'policy1', stayId: 'unit1' };
        return { id: 'row1' };
      });
      model.create.mockResolvedValue({ id: 'created1', updatedAt: new Date() });
      model.update.mockImplementation(async () => modelName === 'property' ? property({ updatedAt: new Date() }) : { id: 'updated1', updatedAt: new Date() });
      model.upsert.mockResolvedValue({ id: 'upserted1' });
      model.count.mockResolvedValue(0);
      model.aggregate.mockResolvedValue({ _sum: { total: 0, booked: 0 } });
    }
    prisma.$queryRaw = jest.fn().mockResolvedValue([]);
    uploads = { uploadFiles: jest.fn().mockResolvedValue([]), deletePhoto: jest.fn() };
    scanner = { validateBuffer: jest.fn() };
    service = new PropertiesService(prisma, uploads, scanner);
  });

  const property = (overrides: any = {}) => ({
    id: 'p1', hostId: 'h1', type: 'STAY', status: 'ACTIVE', name: 'Cabin',
    description: '', location: 'Town', currency: 'ZMW', createdAt: new Date(), updatedAt: new Date(),
    stays: [], experiences: [], transports: [], images: [], amenities: [], rules: [], tags: [], recommendations: [], reviews: [], _count: { reviews: 0, bookings: 0 },
    ...overrides,
  });

  it('normalizes tag slugs', () => {
    expect(toTagSlug('  Lake & Forest!  ')).toBe('lake-forest');
  });

  it('queries properties by host/status and normalizes search pagination and filters', async () => {
    prisma.property.findMany.mockResolvedValue([property()]);
    await expect(service.findByHost('h1', PropertyStatus.ACTIVE)).resolves.toMatchObject([{ id: 'p1', type: 'stay' }]);
    expect(prisma.property.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { hostId: 'h1', deletedAt: null, status: 'ACTIVE' } }));
    prisma.property.findMany.mockResolvedValue([property({ stays: [{ isActive: true, rate: 400 }] })]);
    prisma.property.count.mockResolvedValue(1);
    await expect(service.searchProperties({ page: 0, limit: 0, q: 'cabin', vertical: 'stay', amenities: ' WiFi, Pool ', minPriceNgwee: 100, sort: 'price_asc' } as any))
      .resolves.toMatchObject({ data: [{ id: 'p1', price: 400 }], meta: { page: 1, limit: 12, total: 1 } });
    const where = prisma.property.findMany.mock.calls.at(-1)[0].where;
    expect(where).toMatchObject({ status: 'ACTIVE', type: 'STAY', amenities: { some: { name: { in: ['WiFi', 'Pool'] } } } });
  });

  it('loads drafts with ownership checks and handles missing or deleted properties', async () => {
    prisma.property.findMany.mockResolvedValue([property({ status: 'DRAFT' })]);
    await expect(service.findDraftsByHost('h1')).resolves.toHaveLength(1);
    prisma.property.findUnique.mockResolvedValue(property({ status: 'DRAFT' }));
    await expect(service.findDraftById('p1', 'h1')).resolves.toMatchObject({ id: 'p1' });
    prisma.property.findUnique.mockResolvedValue(null);
    await expect(service.findOneFromDb('missing')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.findDraftById('missing', 'h1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows a property owner and admin while hiding properties from unrelated callers', async () => {
    prisma.property.findUnique.mockResolvedValue(property());
    await expect((service as any).assertOwnership('p1', 'h1')).resolves.toMatchObject({ id: 'p1' });
    prisma.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    await expect((service as any).assertOwnership('p1', 'admin')).resolves.toMatchObject({ id: 'p1' });
    prisma.user.findUnique.mockResolvedValue({ role: 'CUSTOMER' });
    await expect((service as any).assertOwnership('p1', 'other')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('groups public tags and filters listings by tag criteria', async () => {
    prisma.propertyTag.findMany.mockResolvedValue([
      { category: 'CATEGORY', name: 'Stay', slug: 'stay', icon: null },
      { category: 'CUSTOM', name: 'Custom', slug: 'custom', icon: 'x' },
    ]);
    await expect(service.getAllAvailableTags()).resolves.toMatchObject({ CATEGORY: [{ slug: 'stay' }], CUSTOM: [{ slug: 'custom' }] });
    prisma.property.findMany.mockResolvedValue([property()]);
    await expect(service.filterByTags({ category: 'Lake Stay', activity: 'Hiking', tag: 'Popular' } as any)).resolves.toMatchObject([{ id: 'p1' }]);
    expect(prisma.property.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.arrayContaining([expect.any(Object)]) }) }));
  });

  it('returns sample media with optional category and maps fields', async () => {
    prisma.mediaAsset.findMany.mockResolvedValue([{ id: 'm1', url: '/a.jpg', category: 'STAY', source: 'LOCAL', caption: 'A' }]);
    await expect(service.getSampleImages('stay', 5)).resolves.toEqual([{ id: 'm1', url: '/a.jpg', category: 'STAY', source: 'LOCAL', caption: 'A' }]);
    expect(prisma.mediaAsset.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { category: 'STAY' }, take: 5 }));
    await service.getSampleImages();
    expect(prisma.mediaAsset.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: {}, take: 100 }));
  });

  it('returns unit policy/tag/recommendation reads and maps target keys', async () => {
    await service.getUnitPolicies('experience', 'e1');
    expect(prisma.propertyPolicy.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { experienceId: 'e1' } }));
    await service.getTags('transport', 't1');
    expect(prisma.propertyTag.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { transportId: 't1' } }));
    await service.getRecommendations('stay', 's1');
    expect(prisma.propertyRecommendation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { stayId: 's1' } }));
    expect((service as any)._getTagTargetClause('property', 'p1')).toEqual({ propertyId: 'p1' });
  });

  it('adds tags and recommendations after owner verification', async () => {
    prisma.property.findUnique.mockResolvedValue(property());
    prisma.propertyTag.create.mockResolvedValue({ id: 'tag1' });
    await expect(service.addTag('property', 'p1', 'h1', { name: ' Lake View ' } as any)).resolves.toEqual({ id: 'tag1' });
    expect(prisma.propertyTag.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'Lake View', slug: 'lake-view', propertyId: 'p1' }) }));
    prisma.propertyRecommendation.create.mockResolvedValue({ id: 'rec1' });
    await expect(service.addRecommendation('property', 'p1', 'h1', { title: ' Try it ' } as any)).resolves.toEqual({ id: 'rec1' });
    expect(prisma.propertyRecommendation.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ title: 'Try it', audience: 'GENERAL', propertyId: 'p1' }) }));
  });

  it('denies deleting tags and recommendations owned by another host', async () => {
    prisma.propertyTag.findUnique.mockResolvedValue({ id: 't1', property: { hostId: 'h2' } });
    await expect(service.removeTag('t1', 'h1')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.propertyRecommendation.findUnique.mockResolvedValue({ id: 'r1', property: { hostId: 'h2' } });
    await expect(service.removeRecommendation('r1', 'h1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns property policies from a property or a linked stay', async () => {
    prisma.property.findUnique.mockResolvedValue(property({ stays: [], draftData: null }));
    await expect(service.getPropertyPolicies('p1')).resolves.toMatchObject({ propertyId: 'p1' });
    prisma.property.findUnique.mockResolvedValue(null);
    prisma.stay.findUnique.mockResolvedValue({ property: property({ stays: [] }) });
    await expect(service.getPropertyPolicies('s1')).resolves.toMatchObject({ propertyId: 'p1' });
    prisma.stay.findUnique.mockResolvedValue(null);
    await expect(service.getPropertyPolicies('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('synchronizes property status from the target inventory count', async () => {
    await (service as any).syncPropertyStatus('p1', 0);
    expect(prisma.property.update).toHaveBeenLastCalledWith({ where: { id: 'p1' }, data: { status: 'BOOKED' } });
    await (service as any).syncPropertyStatus('p1', 2);
    expect(prisma.property.update).toHaveBeenLastCalledWith({ where: { id: 'p1' }, data: { status: 'ACTIVE' } });
  });

  it('covers property CRUD, draft writes, and public entity loading', async () => {
    await service.createProperty('h1', { type: 'STAY', name: 'Cabin', images: ['/a'], amenities: ['wifi'], rules: ['quiet'], tags: ['Lake'], recommendations: [{ title: 'Hike' }] } as any);
    expect(prisma.property.create).toHaveBeenCalled();
    expect(prisma.propertyTag.createMany).toHaveBeenCalled();
    await service.update('p1', 'h1', { name: 'Updated', isDraft: false, draftData: { step: 2 } } as any);
    await service.remove('p1', 'h1');
    await service.saveDraft('h1', { type: 'STAY', name: 'Draft' } as any);
    await service.updateDraft('p1', 'h1', { name: 'Draft 2' } as any);
    await service.findOneFromDb('p1');
  });

  it('covers stay, experience, and transport unit CRUD paths', async () => {
    prisma.property.findUnique.mockImplementation(async (args: any) => property({ type: args?.where?.id === 'exp-property' ? 'EXPERIENCE' : args?.where?.id === 'transport-property' ? 'TRANSPORT' : 'STAY' }));
    await service.addStay('stay-property', 'h1', { name: 'Room', rate: 200, inventoryCount: 2, policies: [{ title: 'P', body: 'B', category: 'GENERAL' }], tags: ['Lake'], recommendations: [{ title: 'Walk' }] } as any);
    await service.listStays('p1');
    prisma.stay.findFirst.mockResolvedValue({ id: 's1' });
    await service.updateStay('p1', 's1', 'h1', { name: 'Room 2' } as any);
    await service.removeStay('p1', 's1', 'h1');

    await service.addExperience('exp-property', 'h1', { name: 'Hike', slots: [{ startTime: '09:00', endTime: '10:00', maxCapacity: 4 }], rate: 1000, guestPriceTiers: [{ minGuests: 3, rate: 700 }, { minGuests: 2, rate: 800 }], tags: ['Outdoor'], recommendations: [{ title: 'Waterfall' }] } as any);
    await service.listExperiences('p1');
    prisma.experience.findFirst.mockResolvedValue({ id: 'e1', rate: 1000, priceTiers: [] });
    await service.updateExperience('p1', 'e1', 'h1', { name: 'Updated hike', slots: [{ startTime: '10:00', endTime: '11:00', maxCapacity: 5 }], cancellationPolicy: 'FLEXIBLE', guestPriceTiers: [{ minGuests: 2, rate: 800 }] } as any);
    await service.removeExperience('p1', 'e1', 'h1');

    await service.addTransport('transport-property', 'h1', { name: 'Van', capacity: 4, rate: 1500, policies: [{ title: 'Safety', body: 'Seatbelts', category: 'GENERAL' }], tags: ['Road'], recommendations: [{ title: 'Scenic route' }] } as any);
    await service.listTransports('p1');
    prisma.transport.findFirst.mockResolvedValue({ id: 't1' });
    await service.updateTransport('p1', 't1', 'h1', { name: 'Van 2' } as any);
    await service.removeTransport('p1', 't1', 'h1');
  });

  it('covers property media, amenity, and rule management', async () => {
    prisma.propertyImage.findFirst.mockResolvedValue({ sortOrder: 2 });
    prisma.propertyImage.findMany.mockResolvedValue([{ url: '/a.jpg', sortOrder: 0 }]);
    await service.addImages('p1', 'h1', ['/b.jpg']);
    const file = { buffer: Buffer.from('image'), mimetype: 'image/jpeg', originalname: 'a.jpg' } as any;
    scanner.validateBuffer.mockReturnValue(undefined);
    uploads.uploadFiles.mockResolvedValue(['/uploaded.jpg']);
    await service.uploadPropertyImages('p1', 'h1', [file]);
    await service.removeImage('p1', 'h1', '/a.jpg');
    await service.addAmenity('p1', 'h1', 'WiFi', 'wifi');
    await service.removeAmenity('p1', 'h1', 'amenity1');
    prisma.propertyRule.create.mockResolvedValue({ id: 'rule1' });
    await service.addRule('p1', 'h1', 'No smoking');
    await service.removeRule('p1', 'h1', 'rule1');
    await expect(service.uploadPropertyImages('p1', 'h1', [])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('covers owned unit policy, tag, and recommendation management', async () => {
    prisma.stay.findUnique.mockResolvedValue({ id: 's1', property: { hostId: 'h1' } });
    prisma.experience.findUnique.mockResolvedValue({ id: 'e1', property: { hostId: 'h1' } });
    prisma.transport.findUnique.mockResolvedValue({ id: 't1', property: { hostId: 'h1' } });
    await service.addUnitPolicy('stay', 's1', 'h1', { title: 'Check-in', body: 'After 2pm', category: 'GENERAL' } as any);
    await service.setUnitPolicies('experience', 'e1', 'h1', { policies: [{ title: 'Safety', body: 'Wear shoes', category: 'GENERAL' }] } as any);
    prisma.propertyPolicy.findUnique.mockResolvedValue({ id: 'pol1', transportId: 't1' });
    await service.updateUnitPolicy('pol1', 'h1', { title: 'Updated' } as any);
    await service.removeUnitPolicy('pol1', 'h1');
    await service.setTags('stay', 's1', 'h1', ['Forest']);
    await service.addTag('transport', 't1', 'h1', { name: 'Road' } as any);
    prisma.propertyTag.findUnique.mockResolvedValue({ id: 'tag1', experience: { property: { hostId: 'h1' } } });
    await service.removeTag('tag1', 'h1');
    await service.setRecommendations('experience', 'e1', 'h1', [{ title: 'Falls' }] as any);
    await service.addRecommendation('transport', 't1', 'h1', { title: 'Lake route' } as any);
    prisma.propertyRecommendation.findUnique.mockResolvedValue({ id: 'rec1', transport: { property: { hostId: 'h1' } } });
    await service.removeRecommendation('rec1', 'h1');
  });

  it('covers wizard step persistence for each property vertical', async () => {
    const vertical = (id: string) => id.startsWith('exp') ? 'EXPERIENCE' : id.startsWith('trans') ? 'TRANSPORT' : 'STAY';
    prisma.property.findUnique.mockImplementation(async (args: any) => property({
      id: args.where.id,
      type: vertical(args.where.id),
      draftStep: 2,
      stays: [], experiences: [], transports: [],
    }));
    await service.saveWizardStep('stay-p', 'h1', 3, { name: 'Cabin', images: ['/a'], amenities: ['WiFi'], rules: ['Quiet'], tags: ['Lake'], recommendations: [{ title: 'Hike' }], stay: { name: 'Room', inventoryCount: 2 }, policies: [{ title: 'Check in', body: '2pm' }] });
    await service.saveWizardStep('exp-p', 'h1', 4, { experience: { name: 'Walk', rate: 1000, slots: [{ startTime: '09:00', endTime: '10:00', maxCapacity: 4 }], guestPriceTiers: [{ minGuests: 2, rate: 800 }] } });
    await service.saveWizardStep('trans-p', 'h1', 5, { transport: { name: 'Van', capacity: 3, rate: 500 } });
    expect(prisma.stayInventory.create).toHaveBeenCalled();
    expect(prisma.experienceSlot.createMany).toHaveBeenCalled();
    expect(prisma.transportInventory.create).toHaveBeenCalled();
  });

  it('covers listing publishing validation and successful publication', async () => {
    await expect(service.publishListing('p1', 'h1')).rejects.toBeInstanceOf(BadRequestException);
    const complete = property({ description: 'A cabin', location: 'Town', images: [{ url: '/cover.jpg' }], stays: [{ id: 's1' }] });
    prisma.property.findUnique
      .mockResolvedValueOnce(property())
      .mockResolvedValueOnce(complete);
    await service.publishListing('p1', 'h1');
    expect(prisma.property.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'ACTIVE', draftStep: null } }));
  });

  it('covers status changes, deletion, inventory adjustment, pricing, and policy writes', async () => {
    await service.updateListingStatus('p1', 'h1', 'paused');
    expect(prisma.stay.updateMany).toHaveBeenCalled();
    await service.updateListingStatus('p1', 'h1', 'archived');
    await service.deleteListing('p1', 'h1');

    prisma.property.findUnique.mockResolvedValue(property({ type: 'STAY', stays: [{ id: 's1', isActive: true }, { id: 's2', isActive: true }], draftData: {} }));
    await service.adjustInventoryCount('p1', 'h1', { operation: 'decrease', amount: 1 } as any);
    prisma.property.findUnique.mockResolvedValue(property({ type: 'STAY', stays: [{ id: 's1', isActive: true }], draftData: {} }));
    await service.adjustInventoryCount('p1', 'h1', { operation: 'increase', amount: 2 } as any);
    expect(prisma.stay.create).toHaveBeenCalled();

    for (const type of ['EXPERIENCE', 'TRANSPORT'] as const) {
      const units = [{ id: 'inactive1', isActive: false, priceTiers: [] }];
      prisma.property.findUnique.mockResolvedValue(property({ type, experiences: type === 'EXPERIENCE' ? units : [], transports: type === 'TRANSPORT' ? units : [], draftData: {} }));
      await service.adjustInventoryCount('p1', 'h1', { operation: 'increase', amount: 1 } as any);
      await service.updatePropertyPricing('p1', 'h1', { pricePerUnitNgwee: 500 } as any);
    }
    prisma.property.findUnique.mockResolvedValue(property({ type: 'EXPERIENCE', experiences: [{ priceTiers: [{ minGuests: 2, rate: 1200 }] }], draftData: {} }));
    await expect(service.updatePropertyPricing('p1', 'h1', { pricePerUnitNgwee: 1000 } as any)).rejects.toBeInstanceOf(BadRequestException);
    prisma.property.findUnique.mockResolvedValue(property({ type: 'STAY', draftData: {} }));
    await service.updatePropertyPricing('p1', 'h1', { pricePerUnitNgwee: 800, currency: 'USD' } as any);
    prisma.property.findUnique.mockResolvedValue(property({ updatedAt: new Date(), draftData: {} }));
    await service.updatePropertyPolicies('p1', 'h1', { cancellation: { tier: 'flexible' }, houseRules: { customRules: ['No shoes'], smokingAllowed: false, petsAllowed: false, partiesOrEventsAllowed: true, quietHours: { enabled: true } }, securityDeposit: { required: true } } as any);
    expect(prisma.propertyRule.createMany).toHaveBeenCalled();
  });

  it('covers search sort comparators and all listing filter dimensions', async () => {
    prisma.property.findMany.mockResolvedValue([property({ stays: [{ isActive: true, rate: 200 }], _count: { reviews: 3, bookings: 2 } }), property({ id: 'p2', stays: [{ isActive: true, rate: 100 }], _count: { reviews: 5, bookings: 1 } })]);
    for (const sort of ['price_asc', 'price_desc', 'rating', 'popular']) {
      await service.searchProperties({ sort, minPrice: 0, maxPrice: 500, from: 'A', to: 'B', guests: 2, bedrooms: 1 } as any);
    }
    prisma.property.findMany.mockResolvedValue([{ ...property(), id: 'p1' }]);
    for (const query of [
      { category: 'Stay' }, { activity: 'Hiking' }, { amenity: 'Pool' }, { location: 'Town' },
      { tripType: 'ROUND_TRIP' }, { vehicleType: 'VAN' }, { recommendation: 'Popular' }, { tag: 'Lake' },
    ]) await service.filterByTags(query as any);
  });

  it('covers unified listing creation for stay, experience, and transport', async () => {
    prisma.property.create.mockImplementation(async ({ data }: any) => ({ id: 'newproperty1', name: data.name, createdAt: new Date() }));
    const shared = { title: 'River Escape', description: 'A great escape', city: 'Livingstone', province: 'South', address: 'River Road', pricePerUnitNgwee: 10000, images: ['/a.jpg'], amenities: ['Pool'], houseRules: ['No smoking'], cancellationPolicy: 'moderate' };
    await service.createUnifiedListing('h1', { ...shared, vertical: 'stay', inventoryCount: 2, stayDetails: { propertyType: 'Chalet', units: [{ name: 'Unit 1', type: 'Chalet', maxGuests: 2 }], guestFavourites: ['Pool'], standoutAmenities: ['View'], safetyAmenities: ['Alarm'] } } as any);
    await service.createUnifiedListing('h1', { ...shared, vertical: 'experience', experienceDetails: { slots: [{ startTime: '09:00', endTime: '11:00', maxCapacity: 6, label: 'Morning' }], guestPriceTiers: [{ minGuests: 2, rate: 8000 }], inclusions: ['Guide'] } } as any);
    await service.createUnifiedListing('h1', { ...shared, vertical: 'transport', transportDetails: { vehicleType: 'Van', seatingCapacity: 8, guidelines: ['Bring ID'] } } as any);
    expect(prisma.stay.create).toHaveBeenCalled();
    expect(prisma.experience.create).toHaveBeenCalled();
    expect(prisma.transport.create).toHaveBeenCalled();
  });

  it('covers remaining wizard update and policy replacement callbacks', async () => {
    prisma.property.findUnique.mockImplementation(async (args: any) => property({
      id: args.where.id,
      type: args.where.id.startsWith('exp') ? 'EXPERIENCE' : 'TRANSPORT',
      draftStep: 1,
      stays: [],
      experiences: args.where.id === 'exp-existing' ? [{ id: 'e-existing' }] : [],
      transports: args.where.id === 'trans-existing' ? [{ id: 't-existing' }] : [],
    }));
    await service.saveWizardStep('exp-existing', 'h1', 2, { experience: { guestPriceTiers: [{ minGuests: 2, rate: 700 }], rate: 1000 }, policies: [{ title: 'E', body: 'Rules' }] });
    await service.saveWizardStep('trans-existing', 'h1', 2, { transport: { name: 'Updated van' }, policies: [{ title: 'T', body: 'Rules' }] });
  });

  it('covers detailed property policy mapping and search result filters', async () => {
    prisma.property.findUnique.mockResolvedValue(property({
      draftData: { policies: { cancellation: { tier: 'strict', customText: 'Custom', freeCancellationCutOffHours: 48 }, schedule: { checkInFrom: '15:00', checkInUntil: '20:00', checkOutBefore: '09:00' }, houseRules: { smokingAllowed: false, petsAllowed: false, partiesOrEventsAllowed: false, quietHours: { enabled: true, startTime: '22:00', endTime: '06:00' }, customRules: ['Shoes off'] }, securityDeposit: { required: false }, goodToKnow: { customPoliciesText: 'Bring a torch' } } },
      rules: [{ rule: 'Use the side gate' }],
    }));
    await service.getPropertyPolicies('p1');
    prisma.property.findUnique.mockResolvedValue(property({ draftData: { policies: {} }, rules: [{ rule: 'Respect quiet hours' }] }));
    await service.getPropertyPolicies('p1');
    prisma.property.findMany.mockResolvedValue([property({ stays: [{ isActive: true, rate: 200 }] }), property({ id: 'p2', stays: [{ isActive: true, rate: 50 }] })]);
    await service.searchProperties({ minPriceNgwee: 100, maxPriceNgwee: 300, sort: 'price_desc' } as any);
  });
});
