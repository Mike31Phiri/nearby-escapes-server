import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminPayoutsController } from './controllers/admin.controller';
import { HostPayoutsController } from './controllers/host.controller';
import { PayoutsService } from './payouts.service';

@Module({
  imports: [PrismaModule],
  controllers: [HostPayoutsController, AdminPayoutsController],
  providers: [PayoutsService],
  exports: [PayoutsService],
})
export class PayoutsModule {}
