import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MailService } from './mail.service';
import { EmailEventsProcessor } from './email-events.processor';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import { EMAIL_EVENTS_QUEUE } from '../queues/queues.constants';

@Module({
  imports: [
    ConfigModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([EMAIL_EVENTS_QUEUE]),
  ],
  providers: [MailService, EmailEventsProcessor],
  exports: [MailService],
})
export class MailModule {}
