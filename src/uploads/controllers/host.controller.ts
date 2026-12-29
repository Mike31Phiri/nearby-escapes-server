import { Controller, Delete, Param, Post, Query, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UploadsService } from '../uploads.service';

@ApiTags('Host Uploads')
@ApiBearerAuth('access-token')
@Controller('host/uploads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('avatar')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('avatar'))
  uploadAvatar(@UploadedFile() file: Express.Multer.File) {
    return this.uploads.uploadAvatar(file);
  }

  @Post('stay/:stayId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadStay(@Param('stayId') stayId: string, @UploadedFiles() files: Express.Multer.File[]) {
    const images = await this.uploads.addStayImages(stayId, files.map((f) => ({ buffer: f.buffer, originalname: f.originalname, mimetype: f.mimetype })));
    return { stayId, images };
  }

  @Post('experience/:experienceId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadExperience(@Param('experienceId') experienceId: string, @UploadedFiles() files: Express.Multer.File[]) {
    const images = await this.uploads.addExperienceImages(experienceId, files.map((f) => ({ buffer: f.buffer, originalname: f.originalname, mimetype: f.mimetype })));
    return { experienceId, images };
  }

  @Post('transport/:transportId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadTransport(@Param('transportId') transportId: string, @UploadedFiles() files: Express.Multer.File[]) {
    const images = await this.uploads.addTransportImages(transportId, files.map((f) => ({ buffer: f.buffer, originalname: f.originalname, mimetype: f.mimetype })));
    return { transportId, images };
  }

  @Delete('stay/:stayId/images')
  deleteStay(@Param('stayId') stayId: string, @Query('url') url: string) {
    return this.uploads.deleteStayImage(stayId, decodeURIComponent(url));
  }

  @Delete('experience/:experienceId/images')
  deleteExperience(@Param('experienceId') experienceId: string, @Query('url') url: string) {
    return this.uploads.deleteExperienceImage(experienceId, decodeURIComponent(url));
  }

  @Delete('transport/:transportId/images')
  deleteTransport(@Param('transportId') transportId: string, @Query('url') url: string) {
    return this.uploads.deleteTransportImage(transportId, decodeURIComponent(url));
  }

  @Delete(':key')
  deletePhoto(@Param('key') key: string) {
    return this.uploads.deletePhoto(decodeURIComponent(key));
  }
}
