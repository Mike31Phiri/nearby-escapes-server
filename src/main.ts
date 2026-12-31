import * as dotenv from 'dotenv';
dotenv.config();
process.env.NODE_ENV ||= 'development';

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const port = process.env.PORT || '3000';
  const allowedOrigins = new Set(
    [
      process.env.FRONTEND_URL || 'http://localhost:3001',
      process.env.CORS_ORIGIN,
      process.env.APP_URL,
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
    ] 
      .filter((value): value is string => Boolean(value))
      .flatMap((value) => value.split(','))
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map((origin) =>
        new URL(origin.includes('://') ? origin : `https://${origin}`).origin,
      ),
  );

  app.enableCors({
    origin: (origin, callback) =>
      callback(null, !origin || allowedOrigins.has(origin)),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });
  
  app.use(helmet());
  app.use(cookieParser());
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isUnsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const hasAuthCookie = Boolean(req.cookies?.access_token);
    const origin = req.get('origin');

    // Origin check is for production. Local testing tools do not send an origin.
    if (
      process.env.NODE_ENV === 'production' &&
      isUnsafeMethod &&
      hasAuthCookie &&
      (!origin || !allowedOrigins.has(origin))
    ) {
      return res.status(403).json({ message: 'Invalid request origin' });
    }

    return next();
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  // Lightweight DB health check — exposes real error in production for diagnostics
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get('/api/health', async (_req: any, res: any) => {
    try {
      const prisma = app.get(PrismaService);
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ok', db: 'connected' });
    } catch (e: any) {
      res.status(503).json({ status: 'error', db: 'disconnected', message: e?.message });
    }
  });


  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Nearby Escapes API')
      .setDescription('Backend API for the Nearby Escapes booking platform')
      .setVersion('2.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'access-token',
      )
      .addTag('Auth', 'Authentication & registration')
      .addTag('Users', 'User profile management')
      .addTag('Listings', 'Unified listings — stays, escapes, transport')
      .addTag('Bookings', 'Booking management')
      .addTag('Payments', 'DPO payment processing')
      .addTag('Reviews', 'Reviews and ratings')
      .addTag('Notifications', 'In-app notifications')
      .addTag('Wishlist', 'Saved/wishlisted listings')
      .addTag('Uploads', 'Photo uploads')
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(port, '0.0.0.0');
  console.log(`Application is running on port ${port}`);
}
bootstrap();
