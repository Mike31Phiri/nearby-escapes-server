import { Module } from '@nestjs/common';
import { WishlistService } from './wishlist.service';
import { AdminSavedController } from './controllers/admin.controller';
import { GuestSavedController } from './controllers/guest.controller';
import { HostSavedController } from './controllers/host.controller';

@Module({
  providers: [WishlistService],
  controllers: [GuestSavedController, HostSavedController, AdminSavedController],
  exports: [WishlistService],
})
export class WishlistModule {}
