import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { MediaService, UploadedImageFile } from './media.service';

@Controller()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard)
  @UseInterceptors(
    AnyFilesInterceptor({
      limits: {
        fileSize: 6 * 1024 * 1024, // Hard stream cap slightly above 5MB so <=6MB hits clean 400 validation
        files: 10,
      },
    }),
  )
  async upload(
    @UploadedFiles() rawFiles: UploadedImageFile[] | undefined,
    @Body('folder') folder?: string,
  ): Promise<Record<string, any>> {
    const imageFiles = (rawFiles ?? []).filter(
      (file) => file.fieldname === 'files' || file.fieldname === 'files[]',
    );

    if (imageFiles.length === 0) {
      throw new BadRequestException({
        success: false,
        message: 'Trường "files" bắt buộc phải chứa ít nhất 1 tệp ảnh.',
      });
    }

    const urls = await this.mediaService.saveUploadedImages(imageFiles, folder);
    return {
      success: true,
      message: `Tải lên thành công ${urls.length} tệp tin.`,
      urls,
    };
  }

  @Public()
  @Get('images/*path')
  serveImage(
    @Param('path') rawPath: string | string[],
    @Res() res: Response,
  ): void {
    const normalized = Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath ?? '');
    const { filePath, contentType } = this.mediaService.resolveImageForProxy(normalized);

    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  }
}
