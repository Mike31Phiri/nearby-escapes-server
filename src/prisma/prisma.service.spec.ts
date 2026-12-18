import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  it('connects during module initialization', async () => {
    const service = Object.create(PrismaService.prototype) as PrismaService;
    (service as any).$connect = jest.fn().mockResolvedValue(undefined);
    await service.onModuleInit();
    expect((service as any).$connect).toHaveBeenCalledTimes(1);
  });
});
