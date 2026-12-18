import { ConflictException, NotFoundException } from '@nestjs/common';
import { PoliciesService } from './policies.service';

describe('PoliciesService', () => {
  let prisma: any;
  let service: PoliciesService;
  const now = new Date('2025-01-01T00:00:00.000Z');
  const policy = { id: 'p1', slug: 'terms', title: 'Terms', type: 'TERMS_OF_SERVICE', description: null, isPublished: true, currentVersion: '1.0.0', createdAt: now, updatedAt: now };
  beforeEach(() => {
    prisma = {
      policy: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn(), findUniqueOrThrow: jest.fn() },
      policyVersion: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn() },
      user: { findUnique: jest.fn() },
      $transaction: jest.fn(async (arg: any) => typeof arg === 'function' ? arg(prisma) : Promise.all(arg)),
    };
    service = new PoliciesService(prisma);
  });

  it('creates an initial policy version and handles slug conflicts', async () => {
    prisma.policy.findUnique.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue({ name: 'Admin' });
    prisma.policy.create.mockResolvedValue(policy);
    prisma.policyVersion.create.mockResolvedValue({ id: 'v1' });
    await expect(service.createPolicy({ slug: 'terms', title: 'Terms', content: 'Body' } as any, 'a1')).resolves.toMatchObject({ success: true, data: { version: '1.0.0', status: 'draft' } });
    prisma.policy.findUnique.mockResolvedValue(policy);
    await expect(service.createPolicy({ slug: 'terms' } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it('updates a policy by slug, creates a content version, and handles missing policy', async () => {
    prisma.policy.findFirst.mockResolvedValue(policy);
    prisma.policyVersion.upsert.mockResolvedValue({});
    prisma.policy.update.mockResolvedValue({ ...policy, updatedAt: now });
    await expect(service.updatePolicyBySlugOrId('terms', { title: 'New', content: 'Updated', status: 'published' } as any)).resolves.toMatchObject({ success: true, status: 'published' });
    expect(prisma.policyVersion.upsert).toHaveBeenCalled();
    prisma.policy.findFirst.mockResolvedValue(null);
    await expect(service.updatePolicyBySlugOrId('missing', {} as any)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates policy versions and rejects duplicate or missing versions', async () => {
    prisma.policy.findFirst.mockResolvedValue(policy);
    prisma.policyVersion.findUnique.mockResolvedValue(null);
    prisma.policyVersion.create.mockResolvedValue({ version: '2.0.0' });
    prisma.policy.findUniqueOrThrow.mockResolvedValue({ ...policy, versions: [] });
    await expect(service.createVersion('p1', { version: '2.0.0', content: 'v2' } as any)).resolves.toMatchObject({ latestVersion: { version: '2.0.0' } });
    prisma.policyVersion.findUnique.mockResolvedValue({ id: 'v2' });
    await expect(service.createVersion('p1', { version: '2.0.0' } as any)).rejects.toBeInstanceOf(ConflictException);
    prisma.policy.findFirst.mockResolvedValue(null);
    await expect(service.createVersion('missing', { version: '2.0.0' } as any)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('supports update alias, publish status, and soft deletion', async () => {
    const update = jest.spyOn(service, 'updatePolicyBySlugOrId').mockResolvedValue({ updated: true } as any);
    await expect(service.updatePolicy('terms', {} as any)).resolves.toEqual({ updated: true });
    expect(update).toHaveBeenCalledWith('terms', {});
    prisma.policy.findFirst.mockResolvedValue(policy);
    prisma.policy.update.mockResolvedValue({ id: 'p1', isPublished: false });
    await expect(service.setPublishStatus('terms', false)).resolves.toMatchObject({ message: expect.stringContaining('unpublished') });
    await expect(service.deletePolicy('terms')).resolves.toMatchObject({ id: 'p1', deleted: true });
    expect(prisma.policy.update).toHaveBeenCalledWith(expect.objectContaining({ data: { deletedAt: expect.any(Date), isPublished: false } }));
    prisma.policy.findFirst.mockResolvedValue(null);
    await expect(service.setPublishStatus('missing', true)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deletePolicy('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns paginated admin policies and a detailed policy', async () => {
    prisma.policy.findMany.mockResolvedValue([{ ...policy, _count: { versions: 2 }, createdBy: null }]);
    prisma.policy.count.mockResolvedValue(1);
    await expect(service.getAdminPolicies({ search: 'terms', page: 2, limit: 500 })).resolves.toMatchObject({ data: [{ type: 'terms_of_service', versionsCount: 2 }], meta: { page: 2, limit: 100, totalPages: 1 } });
    prisma.policy.findFirst.mockResolvedValue({ ...policy, createdBy: null, versions: [] });
    await expect(service.getAdminPolicyById('p1')).resolves.toMatchObject({ type: 'terms_of_service' });
    prisma.policy.findFirst.mockResolvedValue(null);
    await expect(service.getAdminPolicyById('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns published policies and current or fallback published content', async () => {
    prisma.policy.findMany.mockResolvedValue([policy]);
    await expect(service.getPublishedPolicies()).resolves.toMatchObject([{ type: 'terms_of_service' }]);
    prisma.policy.findFirst.mockResolvedValue({ ...policy, versions: [{ version: '1.0.0', content: 'Body', effectiveDate: now, summary: 'First' }] });
    await expect(service.getPolicyBySlug('terms')).resolves.toMatchObject({ success: true, data: { contentMarkdown: 'Body' }, availableVersions: [{ version: '1.0.0' }] });
    prisma.policy.findFirst.mockResolvedValue(null);
    await expect(service.getPolicyBySlug('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
