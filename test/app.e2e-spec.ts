jest.mock('@nestjs/bullmq', () => {
  process.env.DISABLE_REDIS = 'true';
  process.env.JWT_SECRET ||= 'test-jwt-secret';
  const { Inject } = jest.requireActual('@nestjs/common');
  class BullModuleStub {}
  const queueProvider = (name: string) => ({
    provide: `BullQueue_${name}`,
    useValue: { add: jest.fn().mockResolvedValue({ id: 'e2e-job' }) },
  });

  Object.assign(BullModuleStub, {
    forRootAsync: () => ({ module: BullModuleStub, global: true }),
    registerQueue: (...queues: Array<{ name: string }>) => {
      class QueueDynamicModule {}
      return {
        module: QueueDynamicModule,
        providers: queues.map(({ name }) => queueProvider(name)),
        exports: queues.map(({ name }) => `BullQueue_${name}`),
      };
    },
  });

  return {
    BullModule: BullModuleStub,
    InjectQueue: (name: string) => Inject(`BullQueue_${name}`),
    getQueueToken: (name: string) => `BullQueue_${name}`,
    Processor: () => () => undefined,
    WorkerHost: class WorkerHost {},
  };
});

jest.mock('@nestjs/schedule', () => {
  class ScheduleModuleStub {}
  Object.assign(ScheduleModuleStub, {
    forRoot: () => ({ module: ScheduleModuleStub }),
  });
  return {
    ScheduleModule: ScheduleModuleStub,
    Cron: () => () => undefined,
    Interval: () => () => undefined,
  };
});

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, INestApplication, VersioningType } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { SearchService } from './../src/search/search.service';
import { PackagesService } from './../src/packages/packages.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SearchService)
      .useValue({ searchStays: jest.fn().mockResolvedValue([]) })
      .overrideProvider(PackagesService)
      .useValue({ listPublished: jest.fn().mockResolvedValue([]) })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    await app.listen(0);
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/search/stays serves the public stay search endpoint', () => {
    return request(app.getHttpServer())
      .get('/api/search/stays')
      .expect(200)
      .expect([]);
  });

  it('GET /api/bookings/grouped rejects unauthenticated requests', () => {
    return request(app.getHttpServer())
      .get('/api/bookings/grouped')
      .expect(401);
  });

  it('POST /api/admin/bookings/:id/check-in rejects unauthenticated requests', () => {
    return request(app.getHttpServer())
      .post('/api/admin/bookings/test-booking/check-in')
      .send({
        invoiceNumber: 'INV-TEST',
        payoutMethod: 'MOBILE_MONEY',
        payoutDestination: { phoneNumber: '+260971234567' },
      })
      .expect(401);
  });

  it('POST /api/payments/dpo/webhook rejects malformed gateway callbacks', () => {
    return request(app.getHttpServer())
      .post('/api/payments/dpo/webhook')
      .send({})
      .expect(400);
  });

  it('GET /api/packages serves the published package catalog', () => {
    return request(app.getHttpServer()).get('/api/packages').expect(200).expect([]);
  });

  it('POST /api/admin/packages is restricted to authenticated administrators', () => {
    return request(app.getHttpServer())
      .post('/api/admin/packages')
      .send({})
      .expect(401);
  });

  it('GET /api/admin/receipts is restricted to authenticated administrators', () => {
    return request(app.getHttpServer())
      .get('/api/admin/receipts')
      .expect(401);
  });

  it('POST /api/admin/receipts/:id/regenerate is restricted to authenticated administrators', () => {
    return request(app.getHttpServer())
      .post('/api/admin/receipts/test-receipt/regenerate')
      .expect(401);
  });

  it('GET /api/notifications/stream requires a signed-in user', () => {
    return request(app.getHttpServer())
      .get('/api/notifications/stream')
      .expect(401);
  });
});
