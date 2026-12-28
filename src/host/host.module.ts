import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { HostBookingsController } from './host.controller';
import { HostBookingsService } from './host.service';

@Module({
  imports: [BookingsModule],
  controllers: [HostBookingsController],
  providers: [HostBookingsService],
})
export class HostModule {}
