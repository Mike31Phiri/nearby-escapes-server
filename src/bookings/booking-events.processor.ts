import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  BOOKING_CONFIRM_PAID_JOB,
  BOOKING_EVENTS_QUEUE,
  BOOKING_HOLD_EXPIRED_JOB,
} from '../queues/queues.constants';
import { BookingsService } from './bookings.service';

@Processor(BOOKING_EVENTS_QUEUE)
export class BookingEventsProcessor extends WorkerHost {
  constructor(private readonly bookings: BookingsService) {
    super();
  }

  async process(job: Job<{ bookingId: string; paidAt?: string }>) {
    if (job.name === BOOKING_HOLD_EXPIRED_JOB) {
      await this.bookings.expireHold(job.data.bookingId);
      return;
    }
    if (job.name !== BOOKING_CONFIRM_PAID_JOB) return;
    await this.bookings.confirmPaid(
      job.data.bookingId,
      job.data.paidAt ? new Date(job.data.paidAt) : new Date(),
    );
  }
}
