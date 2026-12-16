import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { DpoService } from './dpo.service';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import { PAYMENT_EVENTS_QUEUE } from '../queues/queues.constants';
import { PaymentCallbackProcessor } from './payment-callback.processor';
import { BookingsModule } from '../bookings/bookings.module';
import { PackagesModule } from '../packages/packages.module';

@Module({
  imports: [
    PrismaModule,
    NotificationsModule,
    BookingsModule,
    PackagesModule,
    QueuesModule,
    BullModule.registerQueue({ name: PAYMENT_EVENTS_QUEUE }),
  ],
  controllers: [PaymentsController],
  providers: [DpoService, PaymentCallbackProcessor],
  exports: [DpoService],
})
export class PaymentsModule {}
