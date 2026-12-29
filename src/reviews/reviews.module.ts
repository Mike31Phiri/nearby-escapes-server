import { Module } from '@nestjs/common';
import { ReviewsService } from './reviews.service';
import { AdminReviewsController } from './controllers/admin.controller';
import { GuestReviewsController } from './controllers/guest.controller';
import { HostReviewsController } from './controllers/host.controller';

@Module({
  providers: [ReviewsService],
  controllers: [
    GuestReviewsController,
    HostReviewsController,
    AdminReviewsController,
  ],
  exports: [ReviewsService],
})
export class ReviewsModule {}
