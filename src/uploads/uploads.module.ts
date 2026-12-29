import { Module } from '@nestjs/common';
import { UploadsService } from './uploads.service';
import { AdminUploadsController } from './controllers/admin.controller';
import { GuestUploadsController } from './controllers/guest.controller';
import { HostUploadsController } from './controllers/host.controller';
import { S3Service } from './s3.service';
import { MalwareScannerService } from './malware-scanner.service';

@Module({
  providers: [UploadsService, S3Service, MalwareScannerService],
  controllers: [
    GuestUploadsController,
    HostUploadsController,
    AdminUploadsController,
  ],
  exports: [UploadsService, S3Service, MalwareScannerService],
})
export class UploadsModule {}
