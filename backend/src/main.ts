require('dotenv').config();
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';

import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { gzip } from 'zlib';

async function bootstrap() {
  const uploadDir = join(process.cwd(), 'uploads');
  if (!existsSync(uploadDir)) {
    mkdirSync(uploadDir, { recursive: true });
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  // Compress large JSON/text API responses using built-in zlib so 400+ record
  // payloads transfer in ~50 KB instead of ~1 MB over production networks.
  app.use((req: any, res: any, next: () => void) => {
    const acceptEncoding = String(req.headers?.['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEncoding)) {
      return next();
    }

    const originalSend = res.send.bind(res);
    res.send = (body: any) => {
      if (
        res.headersSent ||
        res.getHeader('Content-Encoding') ||
        req.method === 'HEAD' ||
        body == null
      ) {
        return originalSend(body);
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      const isCompressible =
        !contentType ||
        /json|text|javascript|xml|svg/i.test(contentType);
      if (!isCompressible) {
        return originalSend(body);
      }

      const buffer = Buffer.isBuffer(body)
        ? body
        : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));

      if (buffer.length < 1024) {
        return originalSend(body);
      }

      gzip(buffer, (err, compressed) => {
        if (err) {
          return originalSend(body);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        return originalSend(compressed);
      });
      return res;
    };
    return next();
  });
  
  app.use(json({ limit: '50mb' }));
  app.use(urlencoded({ extended: true, limit: '50mb' }));

  app.enableCors();
  app.useGlobalPipes(new ValidationPipe());

  app.useStaticAssets('uploads', {
    prefix: '/uploads/',
    maxAge: 31536000,
    setHeaders: (res, path) => {
      res.set('Access-Control-Allow-Origin', '*');
      const lowerPath = path.toLowerCase();
      if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg') || lowerPath.endsWith('.png') || lowerPath.endsWith('.webp')) {
        res.set('Cache-Control', 'public, max-age=31536000, immutable');
        return;
      }
    }
  });


  const config = new DocumentBuilder()
    .setTitle('Hostel Management System API')
    .setDescription('The Hostel Management System API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`🚀 Application is running on: http://localhost:${port}`);
  console.log(`📚 Swagger documentation is available at: http://localhost:${port}/api`);
}
bootstrap().catch((err) => {
  console.error('Fatal error during application bootstrap:', err);
  process.exit(1);
});
