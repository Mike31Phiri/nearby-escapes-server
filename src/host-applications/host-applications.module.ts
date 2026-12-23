import { Module } from '@nestjs/common';
import { HostApplicationsController } from './host-applications.controller';
import { HostApplicationsService } from './host-applications.service';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [UploadsModule],
  controllers: [HostApplicationsController],
  providers: [HostApplicationsService],
})
export class HostApplicationsModule {}
