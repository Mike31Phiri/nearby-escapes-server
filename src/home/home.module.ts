import { Module } from '@nestjs/common';
import { AdminHomeController } from './controllers/admin.controller';
import { GuestHomeController } from './controllers/guest.controller';
import { HostHomeController } from './controllers/host.controller';
import { HomeService } from './home.service';
import { ListingsModule } from '../listings/listings.module';

@Module({
  imports: [ListingsModule],
  controllers: [
    GuestHomeController,
    HostHomeController,
    AdminHomeController,
  ],
  providers: [HomeService],
})
export class HomeModule {}
