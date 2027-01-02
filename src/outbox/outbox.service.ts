import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_EVENTS_QUEUE,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

/** A booking became PAID. */
export const BOOKING_PAID_EVENT = 'booking.status.Paid';
/** A booking payment failed. */
export const PAYMENT_FAILED_EVENT = 'payment.status.Failed';
/** A booking payment arrived after its hold closed. */
export const PAYMENT_LATE_EVENT = 'payment.status.Late';
/** A package booking became PAID. */
export const PACKAGE_PAID_EVENT = 'packageBooking.status.Paid';
/** A package payment failed. */
export const PACKAGE_PAYMENT_FAILED_EVENT = 'payment.status.PackageFailed';
/** A package payment arrived after its hold closed. */
export const PACKAGE_PAYMENT_LATE_EVENT = 'payment.status.PackageLate';

const MAX_ATTEMPTS = 10;

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private publishing = false;

  constructor(
    private readonly prisma: PrismaService,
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
   * Moves PENDING rows to Redis. The OutboxPublisher cron job calls this every
   * 2 seconds. One row is claimed with SKIP LOCKED, so two publishers never
   * send the same row. After a successful add the row is marked PUBLISHED.
   * Job ids are stable, so a retry of the same event is safe.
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

  /**
   * The receipt worker is the only consumer. It writes the receipt row, builds
   * the PDF, uploads it to S3 and marks the row AVAILABLE. The email cron then
   * sends the file. Notification rows are written in the payment transaction,
   * so this fan-out adds no notification jobs.
   */
  private async dispatch(
    eventType: string,
    aggregateId: string,
    _payload: unknown,
  ): Promise<void> {
    switch (eventType) {
      case BOOKING_PAID_EVENT:
        await this.receiptQueue.add(
          RECEIPT_GENERATION_JOB,
          { bookingId: aggregateId },
          { jobId: `receipt-${aggregateId}` },
        );
        return;
      case PACKAGE_PAID_EVENT:
        await this.receiptQueue.add(
          PACKAGE_RECEIPT_GENERATION_JOB,
          { packageBookingId: aggregateId },
          { jobId: `package-receipt-${aggregateId}` },
        );
        return;
      case PAYMENT_FAILED_EVENT:
      case PAYMENT_LATE_EVENT:
      case PACKAGE_PAYMENT_FAILED_EVENT:
      case PACKAGE_PAYMENT_LATE_EVENT:
        // The payment service writes the notification row in its own
        // transaction. Nothing else to add here.
        return;
      default:
        this.logger.warn(`Outbox: skip unknown event type ${eventType}`);
        return;
    }
  }
}
