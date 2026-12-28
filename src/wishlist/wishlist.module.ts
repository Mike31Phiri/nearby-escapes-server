import { Module } from '@nestjs/common';
import { WishlistService } from './wishlist.service';
import { SavedController } from './saved.controller';

@Module({
  providers: [WishlistService],
  controllers: [SavedController],
  exports: [WishlistService],
})
export class WishlistModule {}
