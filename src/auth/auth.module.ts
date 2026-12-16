import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { NotificationsModule } from '../notifications/notifications.module';
import { UploadsModule } from '../uploads/uploads.module';
import { HostApplicationsController } from './host-applications.controller';
import { HostApplicationsService } from './host-applications.service';

import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [
    PassportModule,
    NotificationsModule,
    UploadsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.get('JWT_EXPIRES_IN') ?? '7d' },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [AuthService, HostApplicationsService, JwtStrategy, RolesGuard],
  controllers: [AuthController, HostApplicationsController],
  exports: [AuthService, JwtModule, PassportModule, RolesGuard],
})
export class AuthModule {}
