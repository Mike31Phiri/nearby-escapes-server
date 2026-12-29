import { Module } from '@nestjs/common';
import { PoliciesService } from './policies.service';
import { AdminPoliciesController } from './controllers/admin.controller';
import { GuestPoliciesController } from './controllers/guest.controller';
import { HostPoliciesController } from './controllers/host.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [
    GuestPoliciesController,
    HostPoliciesController,
    AdminPoliciesController,
  ],
  providers: [PoliciesService],
  exports: [PoliciesService],
})
export class PoliciesModule {}
