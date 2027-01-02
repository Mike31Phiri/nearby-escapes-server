import { UploadsService } from './uploads.service';

describe('UploadsService', () => {
  let prisma: any;
  let s3: any;
  let malwareScanner: any;
  let service: UploadsService;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );

  beforeEach(() => {
    prisma = {};
    s3 = { isEnabled: jest.fn().mockReturnValue(false), upload: jest.fn(), deleteOne: jest.fn() };
    malwareScanner = { validateBuffer: jest.fn() };
    service = new UploadsService(prisma, s3, malwareScanner);
  });

  it('uploads to S3 or returns local placeholder paths', async () => {
    const files = [{ buffer: png, originalname: 'a.png', mimetype: 'image/png' }];
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['/avatars/a.webp']);
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/a.png' });
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['https://cdn/a.webp']);
    expect(s3.upload).toHaveBeenCalledWith(
      expect.any(Buffer),
      'a.webp',
      { folder: 'avatars', contentType: 'image/webp' },
    );
  });

  it('converts image uploads to lossless WebP without resizing', async () => {
    const file = {
      buffer: png,
      originalname: 'large.png',
      mimetype: 'image/png',
    };
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/large.webp' });

    await service.uploadFiles([file], 'gallery');

    expect(s3.upload).toHaveBeenCalledWith(
      expect.any(Buffer),
      'large.webp',
      { folder: 'gallery', contentType: 'image/webp' },
    );
    expect(s3.upload.mock.calls[0][0].length).toBeGreaterThan(0);
  });

  it('validates the buffer on avatar upload', async () => {
    s3.upload.mockResolvedValue({ url: 'https://cdn/avatar.png', key: 'avatars/avatar.png' });
    const file = { buffer: png, originalname: 'avatar.png', mimetype: 'image/png' } as any;
    await expect(service.uploadAvatar(file)).resolves.toEqual({
      url: 'https://cdn/avatar.png',
      key: 'avatars/avatar.png',
    });
    expect(malwareScanner.validateBuffer).toHaveBeenCalledWith(file.buffer, 'image/png', 'avatar.png');
    expect(s3.upload).toHaveBeenCalledWith(
      expect.any(Buffer),
      'avatar.webp',
      { folder: 'avatars', contentType: 'image/webp' },
    );
  });

  it('deletes a photo and tolerates S3 failures', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.deleteOne.mockRejectedValue(new Error('offline'));
    await expect(service.deletePhoto('url')).resolves.toEqual({ deleted: 'url' });
  });

  it('returns image URLs for stay, escape and transport galleries', async () => {
    const files = [{ buffer: png, originalname: 'img.png', mimetype: 'image/png' }];

    await expect(service.getStayImages('s1')).resolves.toEqual([]);
    await expect(service.addStayImages('s1', files)).resolves.toEqual([
      { id: 's1-0', url: '/stays/s1/img.webp', sortOrder: 0 },
    ]);
    await expect(service.deleteStayImage('s1', '/stays/s1/img.png')).resolves.toEqual([]);

    await expect(service.getEscapeImages('e1')).resolves.toEqual([]);
    await expect(service.addEscapeImages('e1', files)).resolves.toEqual([
      { id: 'e1-0', url: '/escapes/e1/img.webp', sortOrder: 0 },
    ]);
    await expect(service.deleteEscapeImage('e1', '/escapes/e1/img.png')).resolves.toEqual([]);

    await expect(service.getTransportImages('t1')).resolves.toEqual([]);
    await expect(service.addTransportImages('t1', files)).resolves.toEqual([
      { id: 't1-0', url: '/transports/t1/img.webp', sortOrder: 0 },
    ]);
    await expect(service.deleteTransportImage('t1', '/transports/t1/img.png')).resolves.toEqual([]);
  });
});
