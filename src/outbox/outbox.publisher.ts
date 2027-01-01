import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OutboxService } from './outbox.service';

@Injectable()
export class OutboxPublisher {
  private readonly logger = new Logger(OutboxPublisher.name);

  constructor(private readonly outbox: OutboxService) {}

  /**
   * Cron job that runs every 2 seconds. It reads the OutboxEvent table for
   * PENDING rows and moves each one to Redis.
   */
  @Cron('*/2 * * * * *', { name: 'outbox-poll' })
  async poll(): Promise<void> {
    try {
      const count = await this.outbox.publishPending();
      if (count > 0) {
        this.logger.debug(`Published ${count} outbox event(s).`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`Outbox poll failed: ${message}`);
    }
  }
}
