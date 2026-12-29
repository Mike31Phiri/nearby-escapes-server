import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { AdminUsersController } from './controllers/admin.controller';
import { GuestProfileController } from './controllers/guest.controller';
import { HostProfileController } from './controllers/host.controller';

@Module({
  providers: [UsersService],
  controllers: [
    GuestProfileController,
    HostProfileController,
    AdminUsersController,
  ],
  exports: [UsersService],
})
export class UsersModule {}
