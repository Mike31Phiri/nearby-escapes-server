import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PAYMENT_FAILED_JOB,
  PAYMENT_SUCCEEDED_JOB,
  PAYMENT_LATE_JOB,
  BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB,
  RECEIPT_READY_NOTIFICATION_JOB,
  PACKAGE_PAYMENT_SUCCEEDED_JOB,
  PACKAGE_PAYMENT_FAILED_JOB,
  PACKAGE_PAYMENT_LATE_JOB,
  PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB,
  PACKAGE_RECEIPT_READY_JOB,
  BOOKING_CREATED_NOTIFICATION_JOB,
  BOOKING_CONFIRMED_NOTIFICATION_JOB,
  BOOKING_CANCELLED_NOTIFICATION_JOB,
  BOOKING_STATUS_UPDATED_NOTIFICATION_JOB,
  BOOKING_CHECKED_IN_NOTIFICATION_JOB,
  BOOKING_CHECKED_OUT_NOTIFICATION_JOB,
} from '../queues/queues.constants';
import { NotificationsService } from './notifications.service';

type NotificationJobData = {
  bookingId?: string;
  packageBookingId?: string;
  cancelledBy?: 'guest' | 'host' | 'admin';
  status?: string;
};

@Processor(NOTIFICATION_EVENTS_QUEUE)
export class NotificationEventsProcessor extends WorkerHost {
  constructor(private readonly notifications: NotificationsService) {
    super();
  }

  async process(job: Job<NotificationJobData>): Promise<void> {
    if (job.name === PAYMENT_SUCCEEDED_JOB) {
      await this.notifications.processBookingPaid(job.data.bookingId!);
    } else if (job.name === PAYMENT_FAILED_JOB) {
      await this.notifications.processPaymentFailed(job.data.bookingId!);
    } else if (job.name === PAYMENT_LATE_JOB) {
      await this.notifications.processLatePayment(job.data.bookingId!);
    } else if (job.name === BOOKING_HOLD_EXPIRED_NOTIFICATION_JOB) {
      await this.notifications.processHoldExpired(job.data.bookingId!);
    } else if (job.name === RECEIPT_READY_NOTIFICATION_JOB) {
      await this.notifications.processReceiptReady(job.data.bookingId!);
    } else if (job.name === PACKAGE_PAYMENT_SUCCEEDED_JOB) {
      await this.notifications.processPackageBookingPaid(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_PAYMENT_FAILED_JOB) {
      await this.notifications.processPackagePaymentFailed(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_PAYMENT_LATE_JOB) {
      await this.notifications.processPackageLatePayment(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_HOLD_EXPIRED_NOTIFICATION_JOB) {
      await this.notifications.processPackageHoldExpired(job.data.packageBookingId!);
    } else if (job.name === PACKAGE_RECEIPT_READY_JOB) {
      await this.notifications.processPackageReceiptReady(job.data.packageBookingId!);
    } else if (job.name === BOOKING_CREATED_NOTIFICATION_JOB) {
      await this.notifications.processBookingCreated(job.data.bookingId!);
    } else if (job.name === BOOKING_CONFIRMED_NOTIFICATION_JOB) {
      await this.notifications.processBookingConfirmed(job.data.bookingId!);
    } else if (job.name === BOOKING_CANCELLED_NOTIFICATION_JOB) {
      await this.notifications.processBookingCancelled(
        job.data.bookingId!,
        job.data.cancelledBy!,
      );
    } else if (job.name === BOOKING_STATUS_UPDATED_NOTIFICATION_JOB) {
      await this.notifications.processBookingStatusUpdated(
        job.data.bookingId!,
        job.data.status!,
      );
    } else if (job.name === BOOKING_CHECKED_IN_NOTIFICATION_JOB) {
      await this.notifications.processBookingCheckedIn(job.data.bookingId!);
    } else if (job.name === BOOKING_CHECKED_OUT_NOTIFICATION_JOB) {
      await this.notifications.processBookingCheckedOut(job.data.bookingId!);
    }
  }
}
