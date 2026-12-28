import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { GlobalJwtAuthGuard } from './auth/guards/global-jwt-auth.guard';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { PropertiesModule } from './properties/properties.module';
import { BookingsModule } from './bookings/bookings.module';
import { HostModule } from './host/host.module';
import { AdminModule } from './admin/admin.module';
import { PaymentsModule } from './payments/payments.module';
import { ReviewsModule } from './reviews/reviews.module';
import { NotificationsModule } from './notifications/notifications.module';
import { WishlistModule } from './wishlist/wishlist.module';
import { UploadsModule } from './uploads/uploads.module';
import { ScheduleModule } from '@nestjs/schedule';
import { ZohoModule } from './zoho/zoho.module';
import { PoliciesModule } from './policies/policies.module';
import { DisputesModule } from './disputes/disputes.module';
import { QueuesModule } from './queues/queues.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { OutboxModule } from './outbox/outbox.module';
import { PackagesModule } from './packages/packages.module';
import { HomeModule } from './home/home.module';
import { ActivityLogInterceptor } from './activity-log/activity-log.interceptor';
/*The consolidation of all the modules */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 600 }]),
    PrismaModule,
    AuthModule,
    UsersModule,
    PropertiesModule,
    BookingsModule,
    HostModule,
    AdminModule,
    PaymentsModule,
    ReviewsModule,
    NotificationsModule,
    WishlistModule,
    UploadsModule,
    ZohoModule,
    PoliciesModule,
    DisputesModule,
    QueuesModule,
    ReceiptsModule,
    OutboxModule,
    PackagesModule,
    HomeModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: GlobalJwtAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: ActivityLogInterceptor },
  ],
})
export class AppModule {}
