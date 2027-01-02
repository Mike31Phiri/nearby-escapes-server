import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MailService } from './mail.service';
import { ReceiptEmailCron } from './receipt-email.cron';
import { PrismaModule } from '../prisma/prisma.module';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [ConfigModule, PrismaModule, UploadsModule],
  providers: [MailService, ReceiptEmailCron],
  exports: [MailService],
})
export class MailModule {}
