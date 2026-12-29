import { Module } from '@nestjs/common';
import { AdminDisputesController } from './controllers/admin.controller';
import { GuestDisputesController } from './controllers/guest.controller';
import { HostDisputesController } from './controllers/host.controller';
import { DisputesService } from './disputes.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [
    GuestDisputesController,
    HostDisputesController,
    AdminDisputesController,
  ],
  providers: [DisputesService],
  exports: [DisputesService],
})
export class DisputesModule {}
