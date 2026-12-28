import { Module } from '@nestjs/common';
import { ListingsService, PropertiesService } from './listings.service';
import { HostListingsController } from './controllers/host.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [
    PrismaModule,
    UploadsModule,
  ],
  controllers: [
    HostListingsController, AdminListingsController, GuestListingsController
  ],
  providers: [ListingsService],
  exports: [ListingsService],
})
export class ListingsModule {}
