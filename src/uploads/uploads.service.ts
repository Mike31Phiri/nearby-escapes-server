import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from './s3.service';
import { MalwareScannerService } from './malware-scanner.service';

export interface UploadFile {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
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
    const result = await this.s3.upload(buffer, file.originalname, {
      folder: 'avatars',
      contentType: file.mimetype,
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
      if (this.s3.isEnabled()) {
        const result = await this.s3.upload(file.buffer, file.originalname, {
          folder,
          contentType: file.mimetype,
        });
        urls.push(result.url);
      } else {
        this.logger.warn('S3 not configured - using placeholder URL');
        const key = `${folder || 'uploads'}/${file.originalname}`;
        urls.push(`/${key}`);
      }
    }
    return urls;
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

  // The MVP catalogue holds no image tables. These endpoints still upload
  // files and return the URLs, so the partner UI keeps the same contract.
  private async displayImages(ownerId: string, folder: string, files: UploadFile[]) {
    const urls = await this.uploadFiles(files, folder);
    return urls.map((url, index) => ({
      id: `${ownerId}-${index}`,
      url,
      sortOrder: index,
    }));
  }

  async getStayImages(_stayId: string) {
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }

  async addStayImages(stayId: string, files: UploadFile[]) {
    return this.displayImages(stayId, `stays/${stayId}`, files);
  }

  async deleteStayImage(_stayId: string, url: string) {
    await this.deletePhoto(url);
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }

  async getExperienceImages(_experienceId: string) {
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }

  async addExperienceImages(experienceId: string, files: UploadFile[]) {
    return this.displayImages(experienceId, `escapes/${experienceId}`, files);
  }

  async deleteExperienceImage(_experienceId: string, url: string) {
    await this.deletePhoto(url);
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }

  async getTransportImages(_transportId: string) {
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }

  async addTransportImages(transportId: string, files: UploadFile[]) {
    return this.displayImages(transportId, `transports/${transportId}`, files);
  }

  async deleteTransportImage(_transportId: string, url: string) {
    await this.deletePhoto(url);
    return [] as Array<{ id: string; url: string; sortOrder: number }>;
  }
}
