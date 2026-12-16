import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  EMAIL_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  PAYMENT_FAILED_JOB,
  PAYMENT_SUCCEEDED_JOB,
  PAYMENT_LATE_JOB,
  BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
  INVOICE_READY_NOTIFICATION_JOB,
  PACKAGE_PAYMENT_SUCCEEDED_JOB,
  PACKAGE_PAYMENT_FAILED_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
  PACKAGE_INVOICE_READY_JOB,
} from '../queues/queues.constants';
import { NotificationsService } from './notifications.service';

@Processor(NOTIFICATION_EVENTS_QUEUE)
export class NotificationEventsProcessor extends WorkerHost {
  constructor(private readonly notifications: NotificationsService) {
    super();
  }

  async process(
    job: Job<{ bookingId?: string; packageBookingId?: string; invoiceNumber?: string }>,
  ): Promise<void> {
    if (job.name === PAYMENT_SUCCEEDED_JOB) {
      await this.notifications.processBookingPaid(job.data.bookingId!);
    } else if (job.name === PAYMENT_FAILED_JOB) {
      await this.notifications.processPaymentFailed(job.data.bookingId!);
    } else if (job.name === PAYMENT_LATE_JOB) {
      await this.notifications.processLatePayment(job.data.bookingId!);
    } else if (job.name === BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB) {
      await this.notifications.processHoldExpired(job.data.bookingId!);
    } else if (job.name === INVOICE_READY_NOTIFICATION_JOB) {
      await this.notifications.processInvoiceReady(
        job.data.bookingId!,
        job.data.invoiceNumber,
      );
    } else if (job.name === PACKAGE_PAYMENT_SUCCEEDED_JOB) {
      await this.notifications.processPackageBookingPaid(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_PAYMENT_FAILED_JOB) {
      await this.notifications.processPackagePaymentFailed(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_PAYMENT_LATE_JOB) {
      await this.notifications.processPackageLatePayment(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB) {
      await this.notifications.processPackageHoldExpired(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_INVOICE_READY_JOB) {
      await this.notifications.processPackageInvoiceReady(
        job.data.packageBookingId!,
        job.data.invoiceNumber,
      );
    }
  }
}

@Processor(EMAIL_EVENTS_QUEUE)
export class EmailEventsProcessor extends WorkerHost {
  constructor(private readonly notifications: NotificationsService) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name === 'email-invoice') {
      await this.notifications.processInvoiceEmail(job.data);
    } else if (job.name === 'email-package-invoice') {
      await this.notifications.processPackageInvoiceEmail(job.data);
    }
  }
}
