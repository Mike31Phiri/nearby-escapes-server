import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { AdminBookingsController } from './admin.controller';
import { AdminBookingsService } from './admin.service';

@Module({
  imports: [BookingsModule],
  controllers: [AdminBookingsController],
  providers: [AdminBookingsService],
})
export class AdminModule {}
