import { InternalServerErrorException } from '@nestjs/common';
import { S3Service } from './s3.service';

describe('S3Service', () => {
  const configValues: Record<string, string> = {
    S3_BUCKET: 'bucket', S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'key', S3_SECRET_ACCESS_KEY: 'secret',
  };
  let service: S3Service;
  let send: jest.Mock;
  beforeEach(() => {
    const config = { get: jest.fn((key: string) => configValues[key]) } as any;
    service = new S3Service(config);
    send = jest.fn().mockResolvedValue({ ETag: 'etag' });
    (service as any).s3 = { send };
  });

  it('reports whether required S3 settings are configured', () => {
    expect(service.isEnabled()).toBe(true);
    configValues.S3_BUCKET = '';
    const disabled = new S3Service({ get: (key: string) => configValues[key] } as any);
    expect(disabled.isEnabled()).toBe(false);
    configValues.S3_BUCKET = 'bucket';
  });

  it('uploads with generated keys and returns the public URL', async () => {
    const result = await service.upload(Buffer.from('data'), 'photo.png', { folder: 'avatars', contentType: 'image/png' });
    expect(result).toMatchObject({ bucket: 'bucket', url: expect.stringMatching(/^https:\/\/bucket\.s3\.eu-west-1\.amazonaws\.com\/avatars\//), etag: 'etag' });
    expect(result.key).toMatch(/^avatars\/.+\.png$/);
  });

  it('uses a caller supplied key and wraps upload failures', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    await expect(service.upload(Buffer.from('data'), 'photo.png', { customKey: 'fixed/key' })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(send.mock.calls[0][0].input.Key).toBe('fixed/key');
  });

  it('uploads multiple files and carries each MIME type', async () => {
    const files = [
      { buffer: Buffer.from('1'), originalname: 'a.png', mimetype: 'image/png' },
      { buffer: Buffer.from('2'), originalname: 'b', mimetype: 'image/jpeg' },
    ];
    await expect(service.uploadMultiple(files, { folder: 'gallery' })).resolves.toHaveLength(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('deletes by URL and silently skips empty keys', async () => {
    await service.deleteOne('https://bucket.example.com/folder/file.png');
    expect(send.mock.calls[0][0].input.Key).toBe('folder/file.png');
    send.mockClear();
    await service.deleteOne('');
    expect(send).not.toHaveBeenCalled();
  });

  it('deletes keys in batches and ignores delete batch failures', async () => {
    const keys = Array.from({ length: 1001 }, (_, i) => `key-${i}`);
    await service.deleteMany(keys);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].input.Delete.Objects).toHaveLength(1000);
    send.mockRejectedValueOnce(new Error('offline'));
    await expect(service.deleteMany(['one'])).resolves.toBeUndefined();
  });

  it('checks bucket access and builds public URLs', async () => {
    await expect(service.checkBucketAccess()).resolves.toBe(true);
    send.mockRejectedValueOnce(new Error('denied'));
    await expect(service.checkBucketAccess()).resolves.toBe(false);
    expect(service.buildPublicUrl('a/b')).toBe('https://bucket.s3.eu-west-1.amazonaws.com/a/b');
  });
});
