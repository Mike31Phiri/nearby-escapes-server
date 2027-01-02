import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { MalwareScannerService } from '../malware-scanner.service';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 10;

export interface ListingImageFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

/**
 * Validates multipart image uploads for listings and returns the files that
 * the S3 upload step needs. Bad files stop the request before any work starts.
 */
@Injectable()
export class ListingImagesPipe
  implements
    PipeTransform<Express.Multer.File[] | undefined, ListingImageFile[]>
{
  private readonly scanner = new MalwareScannerService();

  transform(files: Express.Multer.File[] | undefined): ListingImageFile[] {
    if (!Array.isArray(files) || files.length === 0) {
      throw new BadRequestException('At least one image file is required.');
    }

    if (files.length > MAX_IMAGES) {
      throw new BadRequestException(
        `You can upload up to ${MAX_IMAGES} images at once.`,
      );
    }

    return files.map((file) => {
      const mimetype = (file.mimetype || '').toLowerCase();
      const name = file.originalname || 'image';

      if (!ALLOWED_IMAGE_TYPES.has(mimetype)) {
        throw new BadRequestException(
          `${name} is not a JPEG, PNG or WebP image.`,
        );
      }

      if (!file.buffer || file.buffer.length === 0) {
        throw new BadRequestException(`File ${name} is empty.`);
      }

      if (file.buffer.length > MAX_IMAGE_BYTES) {
        throw new BadRequestException(`${name} is larger than 5 MB.`);
      }

      this.scanner.validateBuffer(
        file.buffer,
        mimetype,
        file.originalname || 'image',
      );

      return {
        buffer: file.buffer,
        originalname: file.originalname,
        mimetype,
      };
    });
  }
}
