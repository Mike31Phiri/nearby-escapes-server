import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { MailService } from './mail.service';
import { EmailEventsProcessor } from './email-events.processor';
import { QueuesModule } from '../queues/queues.module';
import { EMAIL_EVENTS_QUEUE } from '../queues/queues.constants';

@Module({
  imports: [
    ConfigModule,
    QueuesModule,
    BullModule.registerQueue({ name: EMAIL_EVENTS_QUEUE }),
  ],
  providers: [MailService, EmailEventsProcessor],
  exports: [MailService],
})
export class MailModule {}
