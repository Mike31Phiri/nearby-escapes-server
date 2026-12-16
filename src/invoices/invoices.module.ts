import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { ZohoModule } from '../zoho/zoho.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { QueuesModule } from '../queues/queues.module';
import { INVOICE_EVENTS_QUEUE } from '../queues/queues.constants';
import { InvoiceEventsProcessor } from './invoices.processor';

@Module({
  imports: [
    PrismaModule,
    ZohoModule,
    NotificationsModule,
    QueuesModule,
    BullModule.registerQueue({ name: INVOICE_EVENTS_QUEUE }),
  ],
  providers: [InvoiceEventsProcessor],
})
export class InvoicesModule {}
