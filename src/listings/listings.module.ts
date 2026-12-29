import { Module } from '@nestjs/common';
import { ListingsService } from './listings.service';
import { AdminListingsController } from './controllers/admin.controller';
import { GuestListingsController } from './controllers/guest.controller';
import { HostListingsController } from './controllers/host.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [
    PrismaModule,
    UploadsModule,
  ],
  controllers: [
    HostListingsController,
    AdminListingsController,
    GuestListingsController,
  ],
  providers: [ListingsService],
  exports: [ListingsService],
})
export class ListingsModule {}
