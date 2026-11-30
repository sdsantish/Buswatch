import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Enable CORS for frontend
  app.enableCors();

  // Increase payload size limits for GZIP/NDJSON streams
  app.use(require('express').json({ limit: '50mb' }));
  app.use(require('express').raw({ type: 'application/octet-stream', limit: '50mb' }));

  await app.listen(4004);
  console.log('Telemetry service running on port 4004');
  console.log('Application Insights ingestion endpoint: http://localhost:4004/v2/track');
}

bootstrap();
