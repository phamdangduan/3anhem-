import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  escapeRegExp,
  parseQueryBoolean,
  resolveMediaUrl,
  slugify,
} from '../../src/common/utils/string.util';
import { MediaService, UploadedImageFile } from '../../src/modules/media/media.service';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const JPEG_HEADER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]);

describe('Phase 1 String Utilities & MediaService Security (TC-P1-03)', () => {
  let tmpRoot: string;
  let uploadRoot: string;
  let legacyImagesRoot: string;
  let legacyStorageRoot: string;
  let mediaService: MediaService;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stb-media-unit-'));
    uploadRoot = path.join(tmpRoot, 'uploads');
    legacyImagesRoot = path.join(tmpRoot, 'legacy-images');
    legacyStorageRoot = path.join(tmpRoot, 'legacy-storage');
    fs.mkdirSync(legacyImagesRoot, { recursive: true });
    fs.mkdirSync(legacyStorageRoot, { recursive: true });
    fs.writeFileSync(path.join(legacyImagesRoot, 'da-nang.jpg'), JPEG_HEADER);

    const config = new ConfigService({
      UPLOAD_ROOT: uploadRoot,
      LEGACY_IMAGES_ROOT: legacyImagesRoot,
      LEGACY_STORAGE_ROOT: legacyStorageRoot,
    });
    mediaService = new MediaService(config);
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('escapes regex metacharacters and slugifies Vietnamese safely', () => {
    expect(escapeRegExp('Hội An (2026).*+?')).toBe('Hội An \\(2026\\)\\.\\*\\+\\?');
    expect(slugify('Đà Nẵng - Thành Phố Đáng Sống!')).toBe('da-nang-thanh-pho-dang-song');
    expect(slugify('Khách sạn & Resort 5*')).toBe('khach-san-resort-5');
    expect(parseQueryBoolean('1')).toBe(true);
    expect(parseQueryBoolean('false')).toBe(false);
    expect(parseQueryBoolean(undefined)).toBeUndefined();
    expect(resolveMediaUrl('/images/da-nang.jpg', 'http://127.0.0.1:8001')).toBe(
      'http://127.0.0.1:8001/images/da-nang.jpg',
    );
    expect(resolveMediaUrl('https://res.cloudinary.com/x.png', 'http://127.0.0.1:8001')).toBe(
      'https://res.cloudinary.com/x.png',
    );
  });

  it('rejects empty files, forged magic bytes, >5MB payloads, and folder traversal', async () => {
    await expect(mediaService.saveUploadedImages([], 'uploads')).rejects.toBeInstanceOf(
      BadRequestException,
    );

    const validPng: UploadedImageFile = {
      fieldname: 'files',
      originalname: 'ok.png',
      mimetype: 'image/png',
      size: PNG_HEADER.length,
      buffer: PNG_HEADER,
    };

    await expect(mediaService.saveUploadedImages([validPng], '../escape')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      mediaService.saveUploadedImages([validPng], 'a\\b'),
    ).rejects.toBeInstanceOf(BadRequestException);

    const forgedScript: UploadedImageFile = {
      fieldname: 'files',
      originalname: 'shell.jpg',
      mimetype: 'image/jpeg',
      size: 20,
      buffer: Buffer.from('<?php echo "owned"; ?>'),
    };
    await expect(
      mediaService.saveUploadedImages([forgedScript], 'uploads'),
    ).rejects.toBeInstanceOf(BadRequestException);

    const oversized: UploadedImageFile = {
      fieldname: 'files',
      originalname: 'huge.png',
      mimetype: 'image/png',
      size: 5 * 1024 * 1024 + 1,
      buffer: PNG_HEADER,
    };
    await expect(
      mediaService.saveUploadedImages([oversized], 'uploads'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('persists valid PNG uploads and resolves both uploaded & read-only legacy images safely', async () => {
    const validPng: UploadedImageFile = {
      fieldname: 'files',
      originalname: 'banner.png',
      mimetype: 'image/png',
      size: PNG_HEADER.length,
      buffer: PNG_HEADER,
    };

    const urls = await mediaService.saveUploadedImages([validPng], 'locations');
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(/^\/images\/locations\/[a-f0-9]{20}\.png$/);

    const resolvedUploaded = mediaService.resolveImageForProxy(urls[0].slice('/images/'.length));
    expect(resolvedUploaded.contentType).toBe('image/png');
    expect(fs.existsSync(resolvedUploaded.filePath)).toBe(true);

    const resolvedLegacy = mediaService.resolveImageForProxy('da-nang.jpg');
    expect(resolvedLegacy.contentType).toBe('image/jpeg');
    expect(resolvedLegacy.filePath).toBe(path.join(legacyImagesRoot, 'da-nang.jpg'));

    expect(() => mediaService.resolveImageForProxy('../secret.txt')).toThrow(BadRequestException);
    expect(() => mediaService.resolveImageForProxy('missing-file.png')).toThrow(NotFoundException);

    // Non-image / dotfile inside legacy storage dir MUST NOT be exposed
    fs.writeFileSync(path.join(legacyStorageRoot, '.gitignore'), '*\n');
    fs.writeFileSync(path.join(legacyImagesRoot, 'note.txt'), 'secret');
    expect(() => mediaService.resolveImageForProxy('.gitignore')).toThrow(NotFoundException);
    expect(() => mediaService.resolveImageForProxy('note.txt')).toThrow(NotFoundException);

    // Block UPLOAD_ROOT pointing inside Laravel backend/
    expect(
      () =>
        new MediaService(
          new ConfigService({
            UPLOAD_ROOT: path.resolve(process.cwd(), '../backend/public/images'),
          }),
        ),
    ).toThrow(/UPLOAD_ROOT must never point inside legacy Laravel/);

    // Symlink escape guard (directory junction works unprivileged on Windows & Unix)
    const outsideDir = path.join(tmpRoot, 'outside-secret');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'secret.png'), PNG_HEADER);
    const escapeLink = path.join(uploadRoot, 'escape-dir');
    try {
      fs.symlinkSync(outsideDir, escapeLink, 'junction');
      expect(() => mediaService.resolveImageForProxy('escape-dir/secret.png')).toThrow(
        BadRequestException,
      );
      await expect(
        mediaService.saveUploadedImages([validPng], 'escape-dir'),
      ).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      fs.rmSync(escapeLink, { recursive: true, force: true });
    }
  });
});
