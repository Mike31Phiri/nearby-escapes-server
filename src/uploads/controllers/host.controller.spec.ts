import { PATH_METADATA } from '@nestjs/common/constants';
import { HostUploadsController } from './host.controller';

describe('HostUploadsController', () => {
  let uploads: Record<string, jest.Mock>;
  let controller: HostUploadsController;
  const user = { id: 'host-1' };

  beforeEach(() => {
    uploads = {
      addEscapeImages: jest.fn().mockResolvedValue([
        { id: 'escape-1-0', url: 'https://cdn/escapes/escape-1/a.webp', sortOrder: 0 },
      ]),
      deleteEscapeImage: jest.fn().mockResolvedValue([]),
      addListingImages: jest.fn().mockResolvedValue([
        { id: 'listing-1-0', url: 'https://cdn/listings/listing-1/a.webp', sortOrder: 0 },
      ]),
      deleteListingImage: jest.fn().mockResolvedValue([]),
    };
    controller = new HostUploadsController(uploads as any);
  });

  it('uses the current escape upload route and delegates escape uploads', async () => {
    const file = {
      buffer: Buffer.from('image'),
      originalname: 'a.webp',
      mimetype: 'image/webp',
    } as Express.Multer.File;

    await expect(controller.uploadEscape(user, 'escape-1', [file])).resolves.toEqual({
      escapeId: 'escape-1',
      images: [
        {
          id: 'escape-1-0',
          url: 'https://cdn/escapes/escape-1/a.webp',
          sortOrder: 0,
        },
      ],
    });
    expect(uploads.addEscapeImages).toHaveBeenCalledWith(
      'escape-1',
      [
        {
          buffer: file.buffer,
          originalname: 'a.webp',
          mimetype: 'image/webp',
        },
      ],
      user,
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.uploadEscape,
      ),
    ).toBe('escape/:escapeId/images');
  });

  it('uses the current escape delete route and delegates escape deletes', () => {
    controller.deleteEscape(user, 'escape-1', 'https%3A%2F%2Fcdn.example%2Fa.webp');
    expect(uploads.deleteEscapeImage).toHaveBeenCalledWith(
      'escape-1',
      'https://cdn.example/a.webp',
      user,
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.deleteEscape,
      ),
    ).toBe('escape/:escapeId/images');
  });

  it('delegates listing image uploads and deletes with the current host', async () => {
    const file = {
      buffer: Buffer.from('image'),
      originalname: 'a.webp',
      mimetype: 'image/webp',
    } as Express.Multer.File;

    await expect(controller.uploadListing(user, 'listing-1', [file])).resolves.toEqual({
      listingId: 'listing-1',
      images: [
        {
          id: 'listing-1-0',
          url: 'https://cdn/listings/listing-1/a.webp',
          sortOrder: 0,
        },
      ],
    });
    expect(uploads.addListingImages).toHaveBeenCalledWith('listing-1', [file], user);
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.uploadListing,
      ),
    ).toBe('listing/:listingId/images');

    controller.deleteListing(user, 'listing-1', 'https%3A%2F%2Fcdn.example%2Fa.webp');
    expect(uploads.deleteListingImage).toHaveBeenCalledWith(
      'listing-1',
      'https://cdn.example/a.webp',
      user,
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.deleteListing,
      ),
    ).toBe('listing/:listingId/images');
  });

  it('does not retain the legacy experience controller methods', () => {
    expect(
      (HostUploadsController.prototype as any).uploadExperience,
    ).toBeUndefined();
    expect(
      (HostUploadsController.prototype as any).deleteExperience,
    ).toBeUndefined();
  });
});
