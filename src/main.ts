import './mongodb-srv-dns';

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { UsersService } from './users/users.service';
import { json } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Increase body size limit for bulk operations (50MB)
  app.use(json({ limit: '50mb' }));
  
  // Ensure admin user exists
  const usersService = app.get(UsersService);
  await usersService.ensureAdminUser();
  
  // Enable CORS for Next.js frontend
  // In development, allow all origins for easier testing
  const isDevelopment = process.env.NODE_ENV !== 'production';
  const allowedOrigins = isDevelopment
    ? true // Allow all origins in development
    : process.env.FRONTEND_URL || 'http://localhost:3000';
  
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const port = process.env.PORT || 3001;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
}
bootstrap();

