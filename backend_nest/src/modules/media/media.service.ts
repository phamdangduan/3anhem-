import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface UploadedImageFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB matching Laravel upload validation (`max:5120`)

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

@Injectable()
export class MediaService {
  private readonly uploadRoot: string;
  private readonly legacyImagesRoot: string;
  private readonly legacyStorageRoot: string;
  private readonly laravelBackendRoot: string;

  constructor(private readonly configService: ConfigService) {
    this.uploadRoot = path.resolve(
      this.configService.get<string>('UPLOAD_ROOT', path.resolve(process.cwd(), 'storage/uploads')),
    );
    this.legacyImagesRoot = path.resolve(
      this.configService.get<string>(
        'LEGACY_IMAGES_ROOT',
        path.resolve(process.cwd(), 'public/images'),
      ),
    );
    this.legacyStorageRoot = path.resolve(
      this.configService.get<string>(
        'LEGACY_STORAGE_ROOT',
        path.resolve(process.cwd(), 'storage/uploads'),
      ),
    );
    this.laravelBackendRoot = path.resolve(process.cwd(), '../backend');

    if (
      this.uploadRoot === this.laravelBackendRoot ||
      this.isInsideBase(this.uploadRoot, this.laravelBackendRoot)
    ) {
      throw new Error('SECURITY ERROR: UPLOAD_ROOT must never point inside legacy Laravel backend/.');
    }
  }

  /**
   * Persist validated images under `UPLOAD_ROOT/<folder>/<random>.<ext>`
   * and return `/images/<folder>/<filename>` paths matching Laravel UploadController.
   */
  async saveUploadedImages(
    files: UploadedImageFile[],
    rawFolder?: string,
  ): Promise<string[]> {
    if (!Array.isArray(files) || files.length === 0) {
      throw new BadRequestException({
        success: false,
        message: 'Vui lòng chọn ít nhất một tệp ảnh để tải lên.',
      });
    }

    const folder = this.sanitizeFolder(rawFolder);
    const validatedFiles = files.map((file) => this.validateImageFile(file));

    const targetDir = path.resolve(this.uploadRoot, folder);
    this.assertPathInsideBase(targetDir, this.uploadRoot);
    await fs.promises.mkdir(this.uploadRoot, { recursive: true });
    const realUploadRoot = fs.realpathSync(this.uploadRoot);
    if (
      realUploadRoot === this.laravelBackendRoot ||
      this.isInsideBase(realUploadRoot, this.laravelBackendRoot)
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Đường dẫn lưu trữ không được phép trỏ vào Laravel backend.',
      });
    }

    await fs.promises.mkdir(targetDir, { recursive: true });
    const realTargetDir = fs.realpathSync(targetDir);
    if (realTargetDir !== realUploadRoot && !this.isInsideBase(realTargetDir, realUploadRoot)) {
      throw new BadRequestException({
        success: false,
        message: 'Phát hiện liên kết thư mục lưu trữ không hợp lệ.',
      });
    }

    const urls: string[] = [];
    for (const { file, ext } of validatedFiles) {
      const randomName = `${crypto.randomBytes(10).toString('hex')}.${ext}`;
      const destinationPath = path.resolve(realTargetDir, randomName);
      this.assertPathInsideBase(destinationPath, realUploadRoot);

      await fs.promises.writeFile(destinationPath, file.buffer);
      urls.push(`/images/${folder}/${randomName}`);
    }

    return urls;
  }

  /**
   * Locate a safe image path across Nest uploads (`UPLOAD_ROOT`) and read-only legacy Laravel dirs.
   * Rejects any path traversal attempts (`..`, `\`, null bytes, absolute paths).
   */
  resolveImageForProxy(rawPath: string): { filePath: string; contentType: string } {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      throw new BadRequestException({
        success: false,
        message: 'Đường dẫn ảnh không hợp lệ.',
      });
    }

    if (
      !decoded ||
      decoded.includes('\0') ||
      decoded.includes('\\') ||
      decoded.startsWith('/')
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Đường dẫn ảnh không hợp lệ.',
      });
    }

    const segments = decoded.split('/').filter((s) => s.length > 0);
    if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
      throw new BadRequestException({
        success: false,
        message: 'Đường dẫn ảnh không hợp lệ.',
      });
    }

    const normalizedRel = segments.join('/');
    const strippedImagesPrefix =
      normalizedRel.startsWith('images/') ? normalizedRel.slice('images/'.length) : normalizedRel;
    const candidateRelPaths = Array.from(new Set([normalizedRel, strippedImagesPrefix])).filter(
      Boolean,
    );

    const searchBases = [
      this.uploadRoot,
      path.join(this.uploadRoot, 'images'),
      this.legacyStorageRoot,
      path.join(this.legacyStorageRoot, 'images'),
      this.legacyImagesRoot,
    ];

    for (const base of searchBases) {
      const resolvedBase = path.resolve(base);
      if (!fs.existsSync(resolvedBase)) {
        continue;
      }
      const realBase = fs.realpathSync(resolvedBase);
      for (const rel of candidateRelPaths) {
        const candidate = path.resolve(realBase, rel);
        if (!this.isInsideBase(candidate, realBase)) {
          continue;
        }
        if (!fs.existsSync(candidate)) {
          continue;
        }
        const realCandidate = fs.realpathSync(candidate);
        if (!this.isInsideBase(realCandidate, realBase)) {
          throw new BadRequestException({
            success: false,
            message: 'Đường dẫn ảnh không hợp lệ.',
          });
        }
        if (!fs.statSync(realCandidate).isFile()) {
          continue;
        }
        const fileName = path.basename(realCandidate);
        const ext = path.extname(fileName).slice(1).toLowerCase();
        const contentType = MIME_BY_EXT[ext];
        if (!fileName || fileName.startsWith('.') || !contentType) {
          continue;
        }
        return {
          filePath: realCandidate,
          contentType,
        };
      }
    }

    if (fs.existsSync(this.legacyImagesRoot)) {
      const realLegacyRoot = fs.realpathSync(this.legacyImagesRoot);
      const defaultFallback = path.resolve(realLegacyRoot, 'default-tour.jpg');
      if (fs.existsSync(defaultFallback)) {
        const realFallback = fs.realpathSync(defaultFallback);
        if (
          this.isInsideBase(realFallback, realLegacyRoot) &&
          fs.statSync(realFallback).isFile()
        ) {
          return {
            filePath: realFallback,
            contentType: 'image/jpeg',
          };
        }
      }
    }

    throw new NotFoundException({
      success: false,
      message: 'Không tìm thấy tệp ảnh.',
    });
  }

  private sanitizeFolder(rawFolder?: string): string {
    const trimmed = String(rawFolder ?? 'uploads')
      .trim()
      .replace(/^\/+|\/+$/g, '');
    if (!trimmed) {
      return 'uploads';
    }
    if (
      trimmed.includes('..') ||
      trimmed.includes('\\') ||
      trimmed.includes('\0') ||
      !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(trimmed)
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Tên thư mục lưu trữ không hợp lệ.',
      });
    }
    return trimmed;
  }

  private validateImageFile(file: UploadedImageFile): { file: UploadedImageFile; ext: string } {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new BadRequestException({
        success: false,
        message: 'Tệp ảnh trống hoặc không hợp lệ.',
      });
    }

    if (file.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException({
        success: false,
        message: `Tệp "${file.originalname}" vượt quá giới hạn tối đa 5MB.`,
      });
    }

    const ext = path.extname(file.originalname || '').slice(1).toLowerCase();
    const expectedMime = MIME_BY_EXT[ext];
    const normalizedMime = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
    if (!expectedMime || !ALLOWED_MIMES.has(normalizedMime)) {
      throw new BadRequestException({
        success: false,
        message: 'Định dạng tệp không được hỗ trợ. Chỉ chấp nhận jpeg, png, jpg, gif, webp.',
      });
    }

    const detectedType = this.detectImageSignature(file.buffer);
    if (!detectedType || detectedType !== expectedMime || detectedType !== normalizedMime) {
      throw new BadRequestException({
        success: false,
        message: 'Nội dung tệp không khớp với định dạng ảnh hợp lệ.',
      });
    }

    return { file, ext };
  }

  private detectImageSignature(buf: Buffer): string | null {
    if (buf.length < 12) return null;

    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }

    // GIF87a / GIF89a
    const gifHeader = buf.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return 'image/gif';
    }

    // WEBP: RIFF....WEBP
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }

    return null;
  }

  private isInsideBase(candidate: string, baseDir: string): boolean {
    const normalizedBase = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
    return candidate.startsWith(normalizedBase);
  }

  private assertPathInsideBase(candidate: string, baseDir: string): void {
    if (!this.isInsideBase(candidate, path.resolve(baseDir))) {
      throw new BadRequestException({
        success: false,
        message: 'Đường dẫn lưu trữ không hợp lệ.',
      });
    }
  }
}
