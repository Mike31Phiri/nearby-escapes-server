import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  BOOKING_CONFIRMED_NOTIFICATION_JOB,
  NOTIFICATION_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

/** The only outbox event for now: a booking became PAID. */
export const BOOKING_PAID_EVENT = 'booking.status.Paid';

const MAX_ATTEMPTS = 10;

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private publishing = false;

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private readonly notificationQueue: Queue,
    @InjectQueue(RECEIPT_EVENTS_QUEUE)
    private readonly receiptQueue: Queue,
  ) {}

  /**
   * Writes one outbox row inside the caller's transaction. If the business
   * write rolls back, the event disappears with it.
   */
  async record(
    tx: Prisma.TransactionClient,
    eventType: string,
    aggregateId: string,
    payload: Prisma.InputJsonValue,
  ) {
    return tx.outboxEvent.create({
      data: { eventType, aggregateId, payload },
    });
  }

  /**
   * Moves PENDING rows to Redis. One row is claimed with SKIP LOCKED, so two
   * publishers never send the same row. After a successful add the row is
   * marked PUBLISHED. Job ids also match the old fixed ids, so a retry of
   * the same event is safe.
   */
  async publishPending(limit = 25): Promise<number> {
    if (this.publishing) return 0;
    this.publishing = true;
    let sent = 0;
    try {
      await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "OutboxEvent"
          WHERE "status" = 'PENDING' AND "availableAt" <= NOW()
          ORDER BY "createdAt"
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        `;

        for (const row of rows) {
          const event = await tx.outboxEvent.findUnique({
            where: { id: row.id },
          });
          if (!event) continue;
          try {
            await this.dispatch(event.eventType, event.aggregateId, event.payload);
            await tx.outboxEvent.update({
              where: { id: event.id },
              data: { status: 'PUBLISHED', publishedAt: new Date() },
            });
            sent += 1;
          } catch (err: unknown) {
            const attempts = event.attempts + 1;
            const message =
              err instanceof Error ? err.message : 'Unknown publish error';
            await tx.outboxEvent.update({
              where: { id: event.id },
              data: {
                attempts,
                lastError: message.slice(0, 500),
                status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
                availableAt: new Date(Date.now() + attempts * 5_000),
              },
            });
            this.logger.error(
              `Outbox event ${event.id} (${event.eventType}) failed: ${message}`,
            );
          }
        }
      });
    } finally {
      this.publishing = false;
    }
    return sent;
  }

  private async dispatch(
    eventType: string,
    aggregateId: string,
    payload: unknown,
  ): Promise<void> {
    if (eventType !== BOOKING_PAID_EVENT) {
      this.logger.warn(`Outbox: skip unknown event type ${eventType}`);
      return;
    }

    const bookingId = aggregateId;
    await this.notificationQueue.add(
      BOOKING_CONFIRMED_NOTIFICATION_JOB,
      { bookingId },
      { jobId: `booking-confirmed-notification-${bookingId}` },
    );
    await this.receiptQueue.add(
      RECEIPT_GENERATION_JOB,
      { bookingId },
      { jobId: `receipt-${bookingId}` },
    );
  }
}
