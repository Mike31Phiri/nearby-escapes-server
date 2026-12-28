/**
 * Redis integration check for the receipt queue.
 * Runs only when REDIS_URL is set in the environment, for example:
 *   REDIS_URL=redis://... npx jest src/receipts/receipts.queue.spec.ts
 */
import { Queue, Worker } from 'bullmq';
import { RECEIPT_EVENTS_QUEUE } from '../queues/queues.constants';

const describeRedis = process.env.REDIS_URL ? describe : describe.skip;

function connection() {
  const url = new URL(process.env.REDIS_URL as string);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
}

describeRedis('receipt queue (Redis)', () => {
  const queueName = `${RECEIPT_EVENTS_QUEUE}-jest-test`;
  let queue: Queue;
  let worker: Worker;

  beforeEach(() => {
    queue = new Queue(queueName, { connection: connection() });
  });

  afterEach(async () => {
    if (worker) await worker.close();
    if (queue) {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('stores a job and lets a worker finish it', async () => {
    const job = await queue.add('generate-receipt', {
      bookingId: 'test-booking',
    });
    expect(job.id).toBeDefined();

    const seen: string[] = [];
    await new Promise<void>((resolve, reject) => {
      worker = new Worker(
        queueName,
        async (picked) => {
          seen.push(picked.name);
          resolve();
          return { ok: true };
        },
        { connection: connection() },
      );
      worker.on('failed', (_job, err) => reject(err));
      setTimeout(() => reject(new Error('worker did not pick up the job')), 20000);
    });

    expect(seen).toEqual(['generate-receipt']);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const counts = await queue.getJobCounts('completed', 'failed');
    expect(counts.completed).toBe(1);
    expect(counts.failed).toBe(0);
  }, 30000);
});
