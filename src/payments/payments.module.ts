import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { DpoService } from './dpo.service';
import { PaymentsService } from './payments.service';
import { AirtelMoneyService } from './airtel-money.service';
import { MtnMoneyService } from './mtn-money.service';
import { EskrowService } from './eskrow.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BullModule } from '@nestjs/bullmq';
import { QueuesModule } from '../queues/queues.module';
import {
  BOOKING_EVENTS_QUEUE,
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
  PAYMENT_EVENTS_QUEUE,
} from '../queues/queues.constants';
import { PaymentCallbackProcessor } from './payment-callback.processor';
import { BookingsModule } from '../bookings/bookings.module';
import { PackagesModule } from '../packages/packages.module';

@Module({
  imports: [
    PrismaModule,
    BookingsModule,
    PackagesModule,
    QueuesModule,
    BullModule.registerQueue({ name: PAYMENT_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: BOOKING_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: PACKAGE_EVENTS_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_EVENTS_QUEUE }),
  ],
  controllers: [PaymentsController],
  providers: [
    DpoService,
    PaymentsService,
    AirtelMoneyService,
    MtnMoneyService,
    EskrowService,
    PaymentCallbackProcessor,
  ],
  exports: [DpoService, PaymentsService],
})
export class PaymentsModule {}
