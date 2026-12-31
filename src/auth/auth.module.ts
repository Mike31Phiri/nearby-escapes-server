import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { GuestAuthController } from './controllers/guest.controller';
import { HostAuthController } from './controllers/host.controller';
import { AdminAuthController } from './controllers/admin.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { NotificationsModule } from '../notifications/notifications.module';

import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [
    PassportModule,
    NotificationsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.get('JWT_EXPIRES_IN') ?? '7d' },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [AuthService, JwtStrategy, RolesGuard],
  controllers: [
    GuestAuthController,
    HostAuthController,
    AdminAuthController,
  ],
  exports: [AuthService, JwtModule, PassportModule, RolesGuard],
})
export class AuthModule {}
