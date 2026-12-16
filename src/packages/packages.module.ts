import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { QueuesModule } from '../queues/queues.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BOOKING_EVENTS_QUEUE } from '../queues/queues.constants';
import { PackagesController } from './packages.controller';
import { PackageHoldProcessor } from './package-hold.processor';
import { PackagesService } from './packages.service';

@Module({
  imports: [
    PrismaModule,
    QueuesModule,
    NotificationsModule,
    BullModule.registerQueue({ name: BOOKING_EVENTS_QUEUE }),
  ],
  controllers: [PackagesController],
  providers: [PackagesService, PackageHoldProcessor],
  exports: [PackagesService],
})
export class PackagesModule {}
