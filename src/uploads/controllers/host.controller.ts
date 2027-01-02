import { Controller, Delete, Param, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FilesInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UploadsService } from '../uploads.service';
import {
  ListingImageFile,
  ListingImagesPipe,
} from '../pipes/listing-images.pipe';

@ApiTags('Host Uploads')
@ApiBearerAuth('access-token')
@Controller('host/uploads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HOST')
export class HostUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('listing/:listingId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadListing(
    @CurrentUser() user: any,
    @Param('listingId') listingId: string,
    @UploadedFiles(new ListingImagesPipe()) files: ListingImageFile[],
  ) {
    const images = await this.uploads.addListingImages(listingId, files, user);
    return { listingId, images };
  }

  @Post('stay/:stayId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadStay(
    @CurrentUser() user: any,
    @Param('stayId') stayId: string,
    @UploadedFiles(new ListingImagesPipe()) files: ListingImageFile[],
  ) {
    const images = await this.uploads.addStayImages(stayId, files, user);
    return { stayId, images };
  }

  @Post('escape/:escapeId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadEscape(
    @CurrentUser() user: any,
    @Param('escapeId') escapeId: string,
    @UploadedFiles(new ListingImagesPipe()) files: ListingImageFile[],
  ) {
    const images = await this.uploads.addEscapeImages(escapeId, files, user);
    return { escapeId, images };
  }

  @Post('transport/:transportId/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 10))
  async uploadTransport(
    @CurrentUser() user: any,
    @Param('transportId') transportId: string,
    @UploadedFiles(new ListingImagesPipe()) files: ListingImageFile[],
  ) {
    const images = await this.uploads.addTransportImages(
      transportId,
      files,
      user,
    );
    return { transportId, images };
  }

  @Delete('listing/:listingId/images')
  deleteListing(
    @CurrentUser() user: any,
    @Param('listingId') listingId: string,
    @Query('url') url: string,
  ) {
    return this.uploads.deleteListingImage(
      listingId,
      decodeURIComponent(url),
      user,
    );
  }

  @Delete('stay/:stayId/images')
  deleteStay(
    @CurrentUser() user: any,
    @Param('stayId') stayId: string,
    @Query('url') url: string,
  ) {
    return this.uploads.deleteStayImage(stayId, decodeURIComponent(url), user);
  }

  @Delete('escape/:escapeId/images')
  deleteEscape(
    @CurrentUser() user: any,
    @Param('escapeId') escapeId: string,
    @Query('url') url: string,
  ) {
    return this.uploads.deleteEscapeImage(
      escapeId,
      decodeURIComponent(url),
      user,
    );
  }

  @Delete('transport/:transportId/images')
  deleteTransport(
    @CurrentUser() user: any,
    @Param('transportId') transportId: string,
    @Query('url') url: string,
  ) {
    return this.uploads.deleteTransportImage(
      transportId,
      decodeURIComponent(url),
      user,
    );
  }

  @Delete(':key')
  deletePhoto(@Param('key') key: string) {
    return this.uploads.deletePhoto(decodeURIComponent(key));
  }
}
