import { UploadsService } from './uploads.service';

describe('UploadsService', () => {
  let prisma: any;
  let s3: any;
  let service: UploadsService;
  beforeEach(() => {
    prisma = {
      stayImage: { findMany: jest.fn(), findFirst: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
      experienceImage: { findMany: jest.fn(), findFirst: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
      transportImage: { findMany: jest.fn(), findFirst: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
    };
    s3 = { isEnabled: jest.fn().mockReturnValue(false), upload: jest.fn(), deleteOne: jest.fn() };
    service = new UploadsService(prisma, s3);
  });

  it('uploads to S3 or returns local placeholder paths', async () => {
    const files = [{ buffer: Buffer.from('x'), originalname: 'a.png', mimetype: 'image/png' }];
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['/avatars/a.png']);
    s3.isEnabled.mockReturnValue(true);
    s3.upload.mockResolvedValue({ url: 'https://cdn/a.png' });
    await expect(service.uploadFiles(files, 'avatars')).resolves.toEqual(['https://cdn/a.png']);
    expect(s3.upload).toHaveBeenCalledWith(files[0].buffer, 'a.png', { folder: 'avatars', contentType: 'image/png' });
  });

  it('deletes a photo and tolerates S3 failures', async () => {
    s3.isEnabled.mockReturnValue(true);
    s3.deleteOne.mockRejectedValue(new Error('offline'));
    await expect(service.deletePhoto('url')).resolves.toEqual({ deleted: 'url' });
  });

  it.each([
    ['Stay', 'stayImage', 'stayId', 's1'],
    ['Experience', 'experienceImage', 'experienceId', 'e1'],
    ['Transport', 'transportImage', 'transportId', 't1'],
  ])('gets, adds, and deletes %s images', async (_label, table, foreignKey, id) => {
    const model = prisma[table as string];
    model.findMany.mockResolvedValue([{ id: 'i1' }]);
    const getMethod = `get${_label}Images` as keyof UploadsService;
    const addMethod = `add${_label}Images` as keyof UploadsService;
    const deleteMethod = `delete${_label}Image` as keyof UploadsService;
    await expect((service[getMethod] as any)(id)).resolves.toEqual([{ id: 'i1' }]);
    model.findFirst.mockResolvedValue({ sortOrder: 3 });
    const files = [{ buffer: Buffer.from('x'), originalname: 'img.png' }];
    await (service[addMethod] as any)(id, files);
    const url = `/${_label.toLowerCase()}s/${id}/img.png`;
    expect(model.createMany).toHaveBeenCalledWith({ data: [{ [foreignKey as string]: id, url, sortOrder: 4 }] });
    s3.isEnabled.mockReturnValue(false);
    await (service[deleteMethod] as any)(id, url);
    expect(model.deleteMany).toHaveBeenCalledWith({ where: { [foreignKey as string]: id, url } });
  });
});
