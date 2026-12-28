import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OutboxService } from './outbox.service';

@Injectable()
export class OutboxPublisher {
  private readonly logger = new Logger(OutboxPublisher.name);

  constructor(private readonly outbox: OutboxService) {}

  /** Polls the outbox every 2 seconds. */
  @Interval(2_000)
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
