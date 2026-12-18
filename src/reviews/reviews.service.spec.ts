import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ReviewsService } from './reviews.service';

describe('ReviewsService', () => {
  let prisma: any;
  let service: ReviewsService;
  const review = {
    id: 'r1', propertyId: 'p1', bookingRef: null, guestId: 'u1', rating: 5,
    text: 'Great', createdAt: new Date('2024-01-01'), guest: { name: 'Ada', avatar: null },
  };
  beforeEach(() => {
    prisma = {
      property: { findUnique: jest.fn() }, booking: { findUnique: jest.fn() },
      review: { findUnique: jest.fn(), create: jest.fn(), findMany: jest.fn() },
    };
    service = new ReviewsService(prisma);
  });

  it('requires a property or listing identifier', async () => {
    await expect(service.create('u1', { rating: 5 } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates and formats a review for an existing property', async () => {
    prisma.property.findUnique.mockResolvedValue({ id: 'p1' });
    prisma.review.findUnique.mockResolvedValue(null);
    prisma.review.create.mockResolvedValue(review);
    await expect(service.create('u1', { propertyId: 'p1', rating: 5, text: 'Great' } as any)).resolves.toMatchObject({
      id: 'r1', propertyId: 'p1', listingId: 'p1', guestName: 'Ada', rating: 5,
    });
  });

  it('rejects a missing property', async () => {
    prisma.property.findUnique.mockResolvedValue(null);
    await expect(service.create('u1', { propertyId: 'p1', rating: 5 } as any)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates booking ownership and completion before review creation', async () => {
    prisma.property.findUnique.mockResolvedValue({ id: 'p1' });
    prisma.booking.findUnique.mockResolvedValue({ guestId: 'u2', status: 'COMPLETED' });
    await expect(service.create('u1', { propertyId: 'p1', bookingRef: 'b1', rating: 5 } as any)).rejects.toBeInstanceOf(BadRequestException);
    prisma.booking.findUnique.mockResolvedValue({ guestId: 'u1', status: 'PENDING' });
    await expect(service.create('u1', { propertyId: 'p1', bookingRef: 'b1', rating: 5 } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists reviews by property and rejects an unknown property', async () => {
    prisma.property.findUnique.mockResolvedValue({ id: 'p1' });
    prisma.review.findMany.mockResolvedValue([review]);
    await expect(service.findByProperty('p1')).resolves.toMatchObject([{ id: 'r1', guestName: 'Ada' }]);
    prisma.property.findUnique.mockResolvedValue(null);
    await expect(service.findByProperty('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('supports the listing alias and lists a user review with property labels', async () => {
    prisma.property.findUnique.mockResolvedValue({ id: 'p1' });
    prisma.review.findMany.mockResolvedValue([review]);
    await expect(service.findByListing('p1')).resolves.toHaveLength(1);
    prisma.review.findMany.mockResolvedValue([{ ...review, property: { name: 'Lake House' } }]);
    await expect(service.findByUser('u1')).resolves.toMatchObject([{ propertyName: 'Lake House', listingName: 'Lake House' }]);
  });
});
