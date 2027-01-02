import { BadRequestException } from '@nestjs/common';
import { ListingImagesPipe } from './listing-images.pipe';

const pngBuffer = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);

function file(overrides: Record<string, any> = {}) {
  return {
    buffer: pngBuffer,
    originalname: 'photo.png',
    mimetype: 'image/png',
    size: pngBuffer.length,
    ...overrides,
  } as Express.Multer.File;
}

describe('ListingImagesPipe', () => {
  const pipe = new ListingImagesPipe();

  it('transforms valid image files into upload data', () => {
    expect(pipe.transform([file()])).toEqual([
      { buffer: pngBuffer, originalname: 'photo.png', mimetype: 'image/png' },
    ]);
  });

  it('rejects a request with no files', () => {
    expect(() => pipe.transform(undefined)).toThrow(BadRequestException);
    expect(() => pipe.transform([])).toThrow(BadRequestException);
  });

  it('rejects non-image MIME types', () => {
    expect(() =>
      pipe.transform([file({ mimetype: 'application/pdf', originalname: 'a.pdf' })]),
    ).toThrow(BadRequestException);
  });

  it('rejects empty files and files over 5 MB', () => {
    expect(() => pipe.transform([file({ buffer: Buffer.alloc(0) })])).toThrow(BadRequestException);
    expect(() =>
      pipe.transform([file({ buffer: Buffer.concat([pngBuffer, Buffer.alloc(5 * 1024 * 1024)]) })]),
    ).toThrow(BadRequestException);
  });

  it('rejects a file whose bytes do not match the declared image type', () => {
    expect(() =>
      pipe.transform([file({ buffer: Buffer.from('not a png') })]),
    ).toThrow(BadRequestException);
  });
});
