import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as path from 'path';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const configService = app.get(ConfigService);
  const storagePublicRoot = path.resolve(
    process.cwd(),
    configService.get<string>('STORAGE_PUBLIC_ROOT', 'storage/app/public'),
  );
  app.useStaticAssets(storagePublicRoot, { prefix: '/storage/' });
  app.useStaticAssets(path.resolve(process.cwd(), 'public/images'), {
    prefix: '/images/',
  });

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: true,
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidUnknownValues: false,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableShutdownHooks();

  const port = configService.get<number>('PORT', 8001);
  await app.listen(port);
}

void bootstrap();
