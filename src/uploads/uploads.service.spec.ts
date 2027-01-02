import { ForbiddenException, InternalServerErrorException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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

  const user = { id: 'host-1' };
  const listing = {
    id: 'l1',
    images: [],
    partner: { userId: 'host-1' },
  };
  const files = [
    { buffer: png, originalname: 'a.png', mimetype: 'image/png' },
  ];

  beforeEach(() => {
    prisma = {
      listing: {
        findUnique: jest.fn().mockResolvedValue(listing),
        update: jest.fn().mockImplementation(({ data }) => ({
          images: data.images.push ?? data.images.set ?? data.images,
        })),
      },
      stay: { findUnique: jest.fn().mockResolvedValue({ listing }) },
      escape: { findUnique: jest.fn().mockResolvedValue({ listing }) },
      transport: { findUnique: jest.fn().mockResolvedValue({ listing }) },
    };
    s3 = {
      isEnabled: jest.fn().mockReturnValue(false),
      upload: jest.fn(),
      deleteOne: jest.fn().mockResolvedValue(undefined),
      deleteMany: jest.fn().mockResolvedValue(undefined),
    };
    malwareScanner = { validateBuffer: jest.fn() };
    service = new UploadsService(prisma, s3, malwareScanner);
  });

  it('uploads to S3 or returns local placeholder paths', async () => {
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['/avatars/a.webp']);
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/a.webp' });
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['https://cdn/a.webp']);
    expect(s3.upload).toHaveBeenCalledWith(expect.any(Buffer), 'a.webp', {
      folder: 'avatars',
      contentType: 'image/webp',
    });
  });

  it('converts image uploads to lossless WebP without resizing', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/large.webp' });

    await service.uploadFiles(
      [{ buffer: png, originalname: 'large.png', mimetype: 'image/png' }],
      'gallery',
    );

    expect(s3.upload).toHaveBeenCalledWith(expect.any(Buffer), 'large.webp', {
      folder: 'gallery',
      contentType: 'image/webp',
    });
    expect(s3.upload.mock.calls[0][0].length).toBeGreaterThan(0);
  });

  it('validates the buffer on avatar upload', async () => {
    s3.upload.mockResolvedValue({ url: 'https://cdn/avatar.png', key: 'avatars/avatar.webp' });
    const file = { buffer: png, originalname: 'avatar.png', mimetype: 'image/png' } as any;
    await expect(service.uploadAvatar(file)).resolves.toEqual({
      url: 'https://cdn/avatar.png',
      key: 'avatars/avatar.webp',
    });
    expect(malwareScanner.validateBuffer).toHaveBeenCalledWith(file.buffer, 'image/png', 'avatar.png');
    expect(s3.upload).toHaveBeenCalledWith(expect.any(Buffer), 'avatar.webp', {
      folder: 'avatars',
      contentType: 'image/webp',
    });
  });

  it('deletes a photo and tolerates S3 failures', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.deleteOne.mockRejectedValue(new Error('offline'));
    await expect(service.deletePhoto('url')).resolves.toEqual({ deleted: 'url' });
  });

  it('uploads listing images to S3 before it saves the URLs on the listing', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/listings/l1/img.webp', key: 'listings/l1/img.webp' });
    prisma.listing.update.mockResolvedValue({
      images: ['https://cdn/listings/l1/img.webp'],
    });

    await expect(service.addListingImages('l1', files, user)).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/listings/l1/img.webp', sortOrder: 0 },
    ]);

    expect(s3.upload).toHaveBeenCalledWith(expect.any(Buffer), 'a.webp', {
      folder: 'listings/l1',
      contentType: 'image/webp',
    });
    expect(prisma.listing.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { images: { push: ['https://cdn/listings/l1/img.webp'] } },
      select: { images: true },
    });
  });

  it('fails before S3 upload when the host does not own the listing', async () => {
    s3.isEnabled.mockReturnValue(true);
    prisma.listing.findUnique.mockResolvedValue({
      ...listing,
      partner: { userId: 'other-host' },
    });

    await expect(service.addListingImages('l1', files, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(s3.upload).not.toHaveBeenCalled();
    expect(prisma.listing.update).not.toHaveBeenCalled();
  });

  it('fails and writes nothing when S3 is not configured', async () => {
    await expect(service.addListingImages('l1', files, user)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.listing.update).not.toHaveBeenCalled();
  });

  it('fails and writes nothing when S3 upload fails part way', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.upload
      .mockResolvedValueOnce({ url: 'https://cdn/one.webp', key: 'listings/l1/one.webp' })
      .mockRejectedValueOnce(new InternalServerErrorException('S3 down'));

    await expect(
      service.addListingImages(
        'l1',
        [
          { buffer: png, originalname: 'one.png', mimetype: 'image/png' },
          { buffer: png, originalname: 'two.png', mimetype: 'image/png' },
        ],
        user,
      ),
    ).rejects.toBeInstanceOf(InternalServerErrorException);

    expect(prisma.listing.update).not.toHaveBeenCalled();
    expect(s3.deleteMany).toHaveBeenCalledWith(['listings/l1/one.webp']);
  });

  it('removes uploaded files from S3 when saving the listing fails', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/img.webp', key: 'listings/l1/img.webp' });
    prisma.listing.update.mockRejectedValue(new Error('database offline'));

    await expect(service.addListingImages('l1', files, user)).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(s3.deleteMany).toHaveBeenCalledWith(['listings/l1/img.webp']);
  });

  it('deletes an image from the listing array and then from S3', async () => {
    s3.isEnabled.mockReturnValue(true);
    prisma.listing.findUnique.mockResolvedValue({
      ...listing,
      images: ['https://cdn/one.webp', 'https://cdn/two.webp'],
    });
    prisma.listing.update.mockResolvedValue({ images: ['https://cdn/two.webp'] });

    await expect(service.deleteListingImage('l1', 'https://cdn/one.webp', user)).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/two.webp', sortOrder: 0 },
    ]);
    expect(prisma.listing.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { images: { set: ['https://cdn/two.webp'] } },
      select: { images: true },
    });
    expect(s3.deleteOne).toHaveBeenCalledWith('https://cdn/one.webp');
  });

  it('rejects a deletion for an image that is not on the listing', async () => {
    await expect(service.deleteListingImage('l1', 'https://cdn/missing.webp', user)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('resolves stay, escape and transport images to the same listing array', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/img.webp', key: 'listings/l1/img.webp' });
    prisma.listing.update.mockResolvedValue({ images: ['https://cdn/img.webp'] });

    await expect(service.addStayImages('s1', files, user)).resolves.toHaveLength(1);
    expect(prisma.stay.findUnique).toHaveBeenCalled();
    await expect(service.addEscapeImages('e1', files, user)).resolves.toHaveLength(1);
    expect(prisma.escape.findUnique).toHaveBeenCalled();
    await expect(service.addTransportImages('t1', files, user)).resolves.toHaveLength(1);
    expect(prisma.transport.findUnique).toHaveBeenCalled();

    const withImage = { ...listing, images: ['https://cdn/img.webp'] };
    prisma.listing.findUnique.mockResolvedValue(withImage);
    prisma.stay.findUnique.mockResolvedValue({ listing: withImage });
    prisma.escape.findUnique.mockResolvedValue({ listing: withImage });
    prisma.transport.findUnique.mockResolvedValue({ listing: withImage });
    await expect(service.getListingImages('l1')).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/img.webp', sortOrder: 0 },
    ]);
    await expect(service.getStayImages('s1')).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/img.webp', sortOrder: 0 },
    ]);
    await expect(service.getEscapeImages('e1')).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/img.webp', sortOrder: 0 },
    ]);
    await expect(service.getTransportImages('t1')).resolves.toEqual([
      { id: 'l1-0', url: 'https://cdn/img.webp', sortOrder: 0 },
    ]);
  });
});
