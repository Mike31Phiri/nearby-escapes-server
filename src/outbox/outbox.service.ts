import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  BOOKING_CONFIRMED_NOTIFICATION_JOB,
  EINVOICE_CREATE_JOB,
  EINVOICE_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EINVOICE_CREATE_JOB,
  PACKAGE_CONFIRMED_NOTIFICATION_JOB,
  PACKAGE_PAYMENT_FAILED_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_RECEIPT_GENERATION_JOB,
  PAYMENT_FAILED_JOB,
  PAYMENT_LATE_JOB,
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
    @InjectQueue(NOTIFICATION_EVENTS_QUEUE)
    private readonly notificationQueue: Queue,
    @InjectQueue(RECEIPT_EVENTS_QUEUE)
    private readonly receiptQueue: Queue,
    @InjectQueue(EINVOICE_EVENTS_QUEUE)
    private readonly einvoiceQueue: Queue,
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
   * Job ids also match the old fixed ids, so a retry of the same event is
   * safe.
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
    switch (eventType) {
      case BOOKING_PAID_EVENT:
        // TESTING: notification queue disabled. Re-enable this add call when
        // notification jobs are needed again.
        // await this.notificationQueue.add(
        //   BOOKING_CONFIRMED_NOTIFICATION_JOB,
        //   { bookingId: aggregateId },
        //   { jobId: `booking-confirmed-notification-${aggregateId}` },
        // );
        await this.receiptQueue.add(
          RECEIPT_GENERATION_JOB,
          { bookingId: aggregateId },
          { jobId: `receipt-${aggregateId}` },
        );
        await this.einvoiceQueue.add(
          EINVOICE_CREATE_JOB,
          { bookingId: aggregateId },
          { jobId: `einvoice-${aggregateId}` },
        );
        return;
      case PAYMENT_FAILED_EVENT:
        // TESTING: notification queue disabled.
        // await this.notificationQueue.add(
        //   PAYMENT_FAILED_JOB,
        //   { bookingId: aggregateId },
        //   { jobId: `failed-notification-${aggregateId}` },
        // );
        return;
      case PAYMENT_LATE_EVENT:
        // TESTING: notification queue disabled.
        // await this.notificationQueue.add(
        //   PAYMENT_LATE_JOB,
        //   { bookingId: aggregateId },
        //   { jobId: `late-payment-${aggregateId}` },
        // );
        return;
      case PACKAGE_PAID_EVENT:
        // TESTING: notification queue disabled.
        // await this.notificationQueue.add(
        //   PACKAGE_CONFIRMED_NOTIFICATION_JOB,
        //   { packageBookingId: aggregateId },
        //   { jobId: `package-confirmed-notification-${aggregateId}` },
        // );
        await this.receiptQueue.add(
          PACKAGE_RECEIPT_GENERATION_JOB,
          { packageBookingId: aggregateId },
          { jobId: `package-receipt-${aggregateId}` },
        );
        await this.einvoiceQueue.add(
          PACKAGE_EINVOICE_CREATE_JOB,
          { packageBookingId: aggregateId },
          { jobId: `package-einvoice-${aggregateId}` },
        );
        return;
      case PACKAGE_PAYMENT_FAILED_EVENT:
        // TESTING: notification queue disabled.
        // await this.notificationQueue.add(
        //   PACKAGE_PAYMENT_FAILED_JOB,
        //   { packageBookingId: aggregateId },
        //   { jobId: `package-failed-notification-${aggregateId}` },
        // );
        return;
      case PACKAGE_PAYMENT_LATE_EVENT:
        // TESTING: notification queue disabled.
        // await this.notificationQueue.add(
        //   PACKAGE_PAYMENT_LATE_JOB,
        //   { packageBookingId: aggregateId },
        //   { jobId: `package-late-payment-${aggregateId}` },
        // );
        return;
      default:
        this.logger.warn(`Outbox: skip unknown event type ${eventType}`);
        return;
    }
  }
}
