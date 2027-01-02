jest.mock('@nestjs/bullmq', () => ({ InjectQueue: () => () => undefined }));

import {
  BOOKING_PAID_EVENT,
  OutboxService,
  PACKAGE_PAID_EVENT,
  PAYMENT_LATE_EVENT,
} from './outbox.service';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

describe('OutboxService', () => {
  let tx: any;
  let prisma: any;
  let receiptQueue: any;
  let service: OutboxService;

  const setPending = (events: Array<Record<string, any>>) => {
    tx.$queryRaw.mockResolvedValue(events.map((event) => ({ id: event.id })));
    tx.outboxEvent.findUnique.mockImplementation(async ({ where }: any) =>
      events.find((event) => event.id === where.id) ?? null,
    );
  };

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn(),
      outboxEvent: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    prisma = {
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    receiptQueue = { add: jest.fn().mockResolvedValue({ id: 'job' }) };
    service = new OutboxService(prisma, receiptQueue);
  });

  it('adds one receipt job for a paid booking with a stable job id and marks the row PUBLISHED', async () => {
    setPending([
      { id: 'o1', eventType: BOOKING_PAID_EVENT, aggregateId: 'b1', payload: {}, attempts: 0 },
    ]);

    const count = await service.publishPending();

    expect(count).toBe(1);
    expect(receiptQueue.add).toHaveBeenCalledWith(
      RECEIPT_GENERATION_JOB,
      { bookingId: 'b1' },
      { jobId: 'receipt-b1' },
    );
    expect(tx.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { status: 'PUBLISHED', publishedAt: expect.any(Date) },
    });
  });

  it('adds one package receipt job for a paid package booking', async () => {
    setPending([
      { id: 'o2', eventType: PACKAGE_PAID_EVENT, aggregateId: 'p1', payload: {}, attempts: 0 },
    ]);

    await service.publishPending();

    expect(receiptQueue.add).toHaveBeenCalledWith(
      PACKAGE_RECEIPT_GENERATION_JOB,
      { packageBookingId: 'p1' },
      { jobId: 'package-receipt-p1' },
    );
  });

  it('adds no job for late or failed events but still marks them PUBLISHED', async () => {
    setPending([
      { id: 'o3', eventType: PAYMENT_LATE_EVENT, aggregateId: 'b1', payload: {}, attempts: 0 },
    ]);

    const count = await service.publishPending();

    expect(count).toBe(1);
    expect(receiptQueue.add).not.toHaveBeenCalled();
    expect(tx.outboxEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PUBLISHED' }),
      }),
    );
  });

  it('retries a failed publish with a growing delay and keeps the row PENDING', async () => {
    setPending([
      { id: 'o4', eventType: BOOKING_PAID_EVENT, aggregateId: 'b1', payload: {}, attempts: 2 },
    ]);
    receiptQueue.add.mockRejectedValue(new Error('redis down'));

    const count = await service.publishPending();

    expect(count).toBe(0);
    expect(tx.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: 'o4' },
      data: expect.objectContaining({
        attempts: 3,
        status: 'PENDING',
        lastError: 'redis down',
        availableAt: expect.any(Date),
      }),
    });
  });

  it('marks a row FAILED after the tenth failed attempt', async () => {
    setPending([
      { id: 'o5', eventType: BOOKING_PAID_EVENT, aggregateId: 'b1', payload: {}, attempts: 9 },
    ]);
    receiptQueue.add.mockRejectedValue(new Error('redis down'));

    await service.publishPending();

    expect(tx.outboxEvent.update).toHaveBeenCalledWith({
      where: { id: 'o5' },
      data: expect.objectContaining({ attempts: 10, status: 'FAILED' }),
    });
  });

  it('skips a second concurrent run', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    setPending([
      { id: 'o6', eventType: BOOKING_PAID_EVENT, aggregateId: 'b1', payload: {}, attempts: 0 },
    ]);
    receiptQueue.add.mockImplementation(async () => {
      await gate;
      return { id: 'job' };
    });

    const first = service.publishPending();
    await Promise.resolve();
    const second = await service.publishPending();
    release();
    await first;

    expect(second).toBe(0);
    expect(receiptQueue.add).toHaveBeenCalledTimes(1);
  });
});
