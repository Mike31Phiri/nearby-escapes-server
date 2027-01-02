import { PATH_METADATA } from '@nestjs/common/constants';
import { HostUploadsController } from './host.controller';

describe('HostUploadsController', () => {
  let uploads: Record<string, jest.Mock>;
  let controller: HostUploadsController;

  beforeEach(() => {
    uploads = {
      addEscapeImages: jest.fn().mockResolvedValue([
        { id: 'escape-1-0', url: '/escapes/escape-1/a.png', sortOrder: 0 },
      ]),
      deleteEscapeImage: jest.fn().mockResolvedValue([]),
    };
    controller = new HostUploadsController(uploads as any);
  });

  it('uses the current escape upload route and delegates escape uploads', async () => {
    const file = {
      buffer: Buffer.from('image'),
      originalname: 'a.png',
      mimetype: 'image/png',
    } as Express.Multer.File;

    await expect(controller.uploadEscape('escape-1', [file])).resolves.toEqual({
      escapeId: 'escape-1',
      images: [
        {
          id: 'escape-1-0',
          url: '/escapes/escape-1/a.png',
          sortOrder: 0,
        },
      ],
    });
    expect(uploads.addEscapeImages).toHaveBeenCalledWith('escape-1', [
      {
        buffer: file.buffer,
        originalname: 'a.png',
        mimetype: 'image/png',
      },
    ]);
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.uploadEscape,
      ),
    ).toBe('escape/:escapeId/images');
  });

  it('uses the current escape delete route and delegates escape deletes', () => {
    controller.deleteEscape('escape-1', 'https%3A%2F%2Fcdn.example%2Fa.png');
    expect(uploads.deleteEscapeImage).toHaveBeenCalledWith(
      'escape-1',
      'https://cdn.example/a.png',
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        HostUploadsController.prototype.deleteEscape,
      ),
    ).toBe('escape/:escapeId/images');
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
