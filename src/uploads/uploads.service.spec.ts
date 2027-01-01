import { UploadsService } from './uploads.service';

describe('UploadsService', () => {
  let prisma: any;
  let s3: any;
  let malwareScanner: any;
  let service: UploadsService;

  beforeEach(() => {
    prisma = {};
    s3 = { isEnabled: jest.fn().mockReturnValue(false), upload: jest.fn(), deleteOne: jest.fn() };
    malwareScanner = { validateBuffer: jest.fn() };
    service = new UploadsService(prisma, s3, malwareScanner);
  });

  it('uploads to S3 or returns local placeholder paths', async () => {
    const files = [{ buffer: Buffer.from('x'), originalname: 'a.png', mimetype: 'image/png' }];
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['/avatars/a.png']);
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/a.png' });
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['https://cdn/a.png']);
    expect(s3.upload).toHaveBeenCalledWith(files[0].buffer, 'a.png', { folder: 'avatars', contentType: 'image/png' });
  });

  it('validates the buffer on avatar upload', async () => {
    s3.upload.mockResolvedValue({ url: 'https://cdn/avatar.png', key: 'avatars/avatar.png' });
    const file = { buffer: Buffer.from('x'), originalname: 'avatar.png', mimetype: 'image/png' } as any;
    await expect(service.uploadAvatar(file)).resolves.toEqual({
      url: 'https://cdn/avatar.png',
      key: 'avatars/avatar.png',
    });
    expect(malwareScanner.validateBuffer).toHaveBeenCalledWith(file.buffer, 'image/png', 'avatar.png');
  });

  it('deletes a photo and tolerates S3 failures', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.deleteOne.mockRejectedValue(new Error('offline'));
    await expect(service.deletePhoto('url')).resolves.toEqual({ deleted: 'url' });
  });

  it('returns image URLs for stay, experience and transport galleries', async () => {
    const files = [{ buffer: Buffer.from('x'), originalname: 'img.png', mimetype: 'image/png' }];

    await expect(service.getStayImages('s1')).resolves.toEqual([]);
    await expect(service.addStayImages('s1', files)).resolves.toEqual([
      { id: 's1-0', url: '/stays/s1/img.png', sortOrder: 0 },
    ]);
    await expect(service.deleteStayImage('s1', '/stays/s1/img.png')).resolves.toEqual([]);

    await expect(service.getExperienceImages('e1')).resolves.toEqual([]);
    await expect(service.addExperienceImages('e1', files)).resolves.toEqual([
      { id: 'e1-0', url: '/escapes/e1/img.png', sortOrder: 0 },
    ]);
    await expect(service.deleteExperienceImage('e1', '/escapes/e1/img.png')).resolves.toEqual([]);

    await expect(service.getTransportImages('t1')).resolves.toEqual([]);
    await expect(service.addTransportImages('t1', files)).resolves.toEqual([
      { id: 't1-0', url: '/transports/t1/img.png', sortOrder: 0 },
    ]);
    await expect(service.deleteTransportImage('t1', '/transports/t1/img.png')).resolves.toEqual([]);
  });
});
