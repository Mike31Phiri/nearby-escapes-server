jest.mock('@nestjs/bullmq', () => {
  const { Inject } = jest.requireActual('@nestjs/common');
  class BullModuleStub {}
  const queueProvider = (name: string) => ({
    provide: `BullQueue_${name}`,
    useValue: { add: jest.fn().mockResolvedValue({ id: 'e2e-job' }) },
  });

  Object.assign(BullModuleStub, {
    forRootAsync: () => ({ module: BullModuleStub, global: true }),
    registerQueue: (...queues: Array<{ name: string }>) => ({
      module: BullModuleStub,
      providers: queues.map(({ name }) => queueProvider(name)),
      exports: queues.map(({ name }) => `BullQueue_${name}`),
    }),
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
import { BadRequestException, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PackagesService } from './../src/packages/packages.service';
import { PaymentsService } from './../src/payments/payments.service';
import { SearchService } from './../src/search/search.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PackagesService)
      .useValue({
        listPublished: jest.fn().mockResolvedValue([]),
        findPublished: jest.fn().mockResolvedValue({ id: 'p1' }),
      })
      .overrideProvider(SearchService)
      .useValue({
        searchStays: jest.fn().mockResolvedValue([]),
        searchEscapes: jest.fn().mockResolvedValue([]),
        searchTransport: jest.fn().mockResolvedValue([]),
        searchPackages: jest.fn().mockResolvedValue([]),
      })
      .overrideProvider(PaymentsService)
      .useValue({
        handleDpoWebhook: jest.fn().mockImplementation(() => {
          throw new BadRequestException('Malformed callback');
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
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

  it('POST /api/bookings/:id/check-in rejects unauthenticated requests', () => {
    return request(app.getHttpServer())
      .post('/api/bookings/test-booking/check-in')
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
    return request(app.getHttpServer()).get('/api/packages').expect(200);
  });

  it('POST /api/packages is restricted to authenticated administrators', () => {
    return request(app.getHttpServer())
      .post('/api/packages')
      .send({})
      .expect(401);
  });
});
