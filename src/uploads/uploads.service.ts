import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as path from 'path';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service, S3UploadResult } from './s3.service';
import { MalwareScannerService } from './malware-scanner.service';

export interface UploadFile {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
}

interface ListingRef {
  id: string;
  images: string[];
  partner: { userId: string };
}

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private malwareScanner: MalwareScannerService,
  ) {}

  async uploadAvatar(file: Express.Multer.File) {
    if (!file) throw new Error('No file provided');
    let buffer = file.buffer;
    if (!buffer && file.path) {
      const fs = await import('fs');
      if (fs.existsSync(file.path)) buffer = fs.readFileSync(file.path);
    }
    if (buffer) {
      this.malwareScanner.validateBuffer(buffer, file.mimetype, file.originalname);
    }
    if (!buffer) throw new BadRequestException('No file buffer available');
    const converted = await this.convertToWebp({
      buffer,
      originalname: file.originalname,
      mimetype: file.mimetype,
    });
    const result = await this.s3.upload(converted.buffer, converted.originalname, {
      folder: 'avatars',
      contentType: converted.mimetype,
    });
    return { url: result.url, key: result.key };
  }

  /**
   * Upload one or more files to S3 and return their URLs.
   * Falls back to a local storage path if S3 is not configured.
   */
  async uploadFiles(files: UploadFile[], folder?: string): Promise<string[]> {
    const urls: string[] = [];
    for (const file of files) {
      const converted = await this.convertToWebp(file);
      if (this.s3.isEnabled()) {
        const result = await this.s3.upload(
          converted.buffer,
          converted.originalname,
          {
            folder,
            contentType: converted.mimetype,
          },
        );
        urls.push(result.url);
      } else {
        this.logger.warn('S3 not configured - using placeholder URL');
        const key = `${folder || 'uploads'}/${converted.originalname}`;
        urls.push(`/${key}`);
      }
    }
    return urls;
  }

  private async convertToWebp(file: UploadFile): Promise<UploadFile> {
    if (!file.mimetype?.startsWith('image/')) return file;

    try {
      const buffer = await sharp(file.buffer)
        .webp({ lossless: true, effort: 6 })
        .toBuffer();
      const extension = path.extname(file.originalname);
      const baseName = extension
        ? file.originalname.slice(0, -extension.length)
        : file.originalname;
      return {
        buffer,
        originalname: `${baseName || 'image'}.webp`,
        mimetype: 'image/webp',
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new BadRequestException(
        `Unable to convert image to WebP: ${message}`,
      );
    }
  }

  async deletePhoto(url: string) {
    if (this.s3.isEnabled()) {
      await this.s3.deleteOne(url).catch((err) =>
        this.logger.error(
          `Failed to delete S3 object: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ),
      );
    }
    return { deleted: url };
  }

  // ============================================================
  // LISTING IMAGES
  // Flow: pipe validates files -> WebP convert -> S3 upload ->
  // listing row update. If S3 fails, the request fails and no
  // database row changes.
  // ============================================================

  private formatImages(listingId: string, urls: string[]) {
    return urls.map((url, index) => ({
      id: `${listingId}-${index}`,
      url,
      sortOrder: index,
    }));
  }

  private assertOwner(listing: ListingRef, user: { id: string }) {
    if (!user || listing.partner?.userId !== user.id) {
      throw new ForbiddenException(
        'You can only manage images on your own listings.',
      );
    }
  }

  private listingSelect() {
    return {
      id: true,
      images: true,
      partner: { select: { userId: true } },
    } as const;
  }

  private async getListingRef(listingId: string): Promise<ListingRef> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      select: this.listingSelect(),
    });

    if (!listing) throw new NotFoundException('Listing not found.');

    return listing as ListingRef;
  }

  private async listingForStay(stayId: string): Promise<ListingRef> {
    const stay = await this.prisma.stay.findUnique({
      where: { id: stayId },
      select: { listing: { select: this.listingSelect() } },
    });

    if (!stay) throw new NotFoundException('Stay not found.');

    return stay.listing as ListingRef;
  }

  private async listingForEscape(escapeId: string): Promise<ListingRef> {
    const escape = await this.prisma.escape.findUnique({
      where: { id: escapeId },
      select: { listing: { select: this.listingSelect() } },
    });

    if (!escape) throw new NotFoundException('Experience not found.');

    return escape.listing as ListingRef;
  }

  private async listingForTransport(transportId: string): Promise<ListingRef> {
    const transport = await this.prisma.transport.findUnique({
      where: { id: transportId },
      select: { listing: { select: this.listingSelect() } },
    });

    if (!transport) throw new NotFoundException('Transport not found.');

    return transport.listing as ListingRef;
  }

  private async uploadImages(
    listing: ListingRef,
    user: { id: string },
    files: UploadFile[],
  ) {
    this.assertOwner(listing, user);

    if (!files || files.length === 0) {
      throw new BadRequestException('At least one image file is required.');
    }

    if (!this.s3.isEnabled()) {
      throw new ServiceUnavailableException(
        'Image storage is not configured. Images were not saved.',
      );
    }

    const uploaded: S3UploadResult[] = [];

    try {
      for (const file of files) {
        const converted = await this.convertToWebp(file);
        const result = await this.s3.upload(
          converted.buffer,
          converted.originalname,
          {
            folder: `listings/${listing.id}`,
            contentType: converted.mimetype,
          },
        );
        uploaded.push(result);
      }
    } catch (err) {
      await this.removeUploadedKeys(uploaded);
      throw err;
    }

    const urls = uploaded.map((item) => item.url);
    let savedImages: string[];

    try {
      const updated = await this.prisma.listing.update({
        where: { id: listing.id },
        data: { images: { push: urls } },
        select: { images: true },
      });
      savedImages = updated.images ?? [];
    } catch (err) {
      await this.removeUploadedKeys(uploaded);
      this.logger.error(
        `Failed to save listing images for ${listing.id}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new InternalServerErrorException(
        'Failed to save listing images. Images were not saved.',
      );
    }

    return this.formatImages(listing.id, savedImages);
  }

  private async removeUploadedKeys(uploaded: S3UploadResult[]) {
    if (!uploaded.length) return;

    try {
      await this.s3.deleteMany(uploaded.map((item) => item.key));
    } catch (err) {
      this.logger.error(
        `Failed to roll back S3 uploads: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async removeImage(
    listing: ListingRef,
    user: { id: string },
    url: string,
  ) {
    this.assertOwner(listing, user);

    if (!url) throw new BadRequestException('Image URL is required.');

    const current = listing.images ?? [];
    const remaining = current.filter((item) => item !== url);

    if (remaining.length === current.length) {
      throw new NotFoundException('Image not found on this listing.');
    }

    const updated = await this.prisma.listing.update({
      where: { id: listing.id },
      data: { images: { set: remaining } },
      select: { images: true },
    });

    await this.deletePhoto(url);

    return this.formatImages(listing.id, updated.images ?? []);
  }

  async getListingImages(listingId: string) {
    const listing = await this.getListingRef(listingId);
    return this.formatImages(listing.id, listing.images ?? []);
  }

  async addListingImages(
    listingId: string,
    files: UploadFile[],
    user: { id: string },
  ) {
    const listing = await this.getListingRef(listingId);
    return this.uploadImages(listing, user, files);
  }

  async deleteListingImage(
    listingId: string,
    url: string,
    user: { id: string },
  ) {
    const listing = await this.getListingRef(listingId);
    return this.removeImage(listing, user, url);
  }

  async getStayImages(stayId: string) {
    const listing = await this.listingForStay(stayId);
    return this.formatImages(listing.id, listing.images ?? []);
  }

  async addStayImages(
    stayId: string,
    files: UploadFile[],
    user: { id: string },
  ) {
    const listing = await this.listingForStay(stayId);
    return this.uploadImages(listing, user, files);
  }

  async deleteStayImage(
    stayId: string,
    url: string,
    user: { id: string },
  ) {
    const listing = await this.listingForStay(stayId);
    return this.removeImage(listing, user, url);
  }

  async getEscapeImages(escapeId: string) {
    const listing = await this.listingForEscape(escapeId);
    return this.formatImages(listing.id, listing.images ?? []);
  }

  async addEscapeImages(
    escapeId: string,
    files: UploadFile[],
    user: { id: string },
  ) {
    const listing = await this.listingForEscape(escapeId);
    return this.uploadImages(listing, user, files);
  }

  async deleteEscapeImage(
    escapeId: string,
    url: string,
    user: { id: string },
  ) {
    const listing = await this.listingForEscape(escapeId);
    return this.removeImage(listing, user, url);
  }

  async getTransportImages(transportId: string) {
    const listing = await this.listingForTransport(transportId);
    return this.formatImages(listing.id, listing.images ?? []);
  }

  async addTransportImages(
    transportId: string,
    files: UploadFile[],
    user: { id: string },
  ) {
    const listing = await this.listingForTransport(transportId);
    return this.uploadImages(listing, user, files);
  }

  async deleteTransportImage(
    transportId: string,
    url: string,
    user: { id: string },
  ) {
    const listing = await this.listingForTransport(transportId);
    return this.removeImage(listing, user, url);
  }
}
