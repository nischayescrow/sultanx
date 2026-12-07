// import { setServers } from 'node:dns/promises';

// Use Cloudflare + Google public DNS (reliable for SRV lookups)
// setServers(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4']);

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // NEW-14 push image (ADM-23a): a 700 KB image as base64 is about 0.95 MB.
  app.useBodyParser('json', { limit: '1mb' });

  // CORS
  app.enableCors({
    origin: process.env.ALLOWED_ORIGINS!.split(','),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'Authorization',
      'Auth',
      'X-Audit-Reason',
    ],
    credentials: true,
  });

  // Cookie parser
  app.use(cookieParser());

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      stopAtFirstError: true,
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  await app.listen(process.env.PORT ?? 5001);
}

bootstrap();
