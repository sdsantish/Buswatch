import { Logger, ValidationPipe, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import { ConfigStore } from './hot-config/config-store.js';
import { corsOptions } from './http/cors.js';

/**
 * Arranque común de api-gateway y de cada svc-*: CORS (shell y remotes), compresión, validación
 * global de DTOs y apagado ordenado (cierra clientes de Service Bus, Blob, etc.).
 */
export async function bootstrapService(rootModule: Type<unknown>, options: { name: string; port: number }) {
  const app = await NestFactory.create<NestExpressApplication>(rootModule, { bufferLogs: false });
  app.enableCors(corsOptions);
  app.use(compression());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? options.port);
  await app.listen(port);
  const logger = new Logger(options.name);
  logger.log(`Listening on http://localhost:${port} · config dir ${app.get(ConfigStore).dataDir}`);
  return app;
}
