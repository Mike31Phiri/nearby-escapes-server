import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  BOOKING_EVENTS_QUEUE,
  BOOKING_HOLD_EXPIRED_JOB,
} from '../queues/queues.constants';
import { BookingsService } from './bookings.service';

@Processor(BOOKING_EVENTS_QUEUE)
export class BookingEventsProcessor extends WorkerHost {
  constructor(private readonly bookings: BookingsService) {
    super();
  }

  async process(job: Job<{ bookingId: string }>) {
    if (job.name !== BOOKING_HOLD_EXPIRED_JOB) return;
    await this.bookings.expireHold(job.data.bookingId);
  }
}
