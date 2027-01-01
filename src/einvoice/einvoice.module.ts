import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ZohoModule } from '../zoho/zoho.module';
import {
  QueueRegistrationModule,
  QueuesModule,
} from '../queues/queues.module';
import { EINVOICE_EVENTS_QUEUE } from '../queues/queues.constants';
import { EinvoiceService } from './einvoice.service';
import { EinvoiceProcessor } from './einvoice.processor';

@Module({
  imports: [
    PrismaModule,
    ZohoModule,
    QueuesModule,
    QueueRegistrationModule.forQueues([EINVOICE_EVENTS_QUEUE]),
  ],
  providers: [EinvoiceService, EinvoiceProcessor],
  exports: [EinvoiceService],
})
export class EinvoiceModule {}
