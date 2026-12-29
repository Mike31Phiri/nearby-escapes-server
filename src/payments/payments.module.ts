import { Module } from '@nestjs/common';
import { AdminPaymentsController } from './controllers/admin.controller';
import { GuestPaymentsController } from './controllers/guest.controller';
import { PaymentCallbackController } from './controllers/callback.controller';
import { DpoService } from './dpo.service';
import { PaymentsService } from './payments.service';
import { AirtelMoneyService } from './airtel-money.service';
import { MtnMoneyService } from './mtn-money.service';
import { EskrowService } from './eskrow.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BookingsModule } from '../bookings/bookings.module';
import { PackagesModule } from '../packages/packages.module';

@Module({
  imports: [PrismaModule, BookingsModule, PackagesModule],
  controllers: [
    GuestPaymentsController,
    AdminPaymentsController,
    PaymentCallbackController,
  ],
  providers: [
    DpoService,
    PaymentsService,
    AirtelMoneyService,
    MtnMoneyService,
    EskrowService,
  ],
  exports: [DpoService, PaymentsService],
})
export class PaymentsModule {}
