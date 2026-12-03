import { Logger, ValidationPipe, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import type { NextFunction, Request, Response } from 'express';
import { ConfigStore } from './hot-config/config-store.js';
import { corsOptions } from './http/cors.js';

/**
 * Arranque común de api-gateway y de cada svc-*: CORS (shell y remotes), compresión, validación
 * global de DTOs y apagado ordenado (cierra clientes de Service Bus, Blob, etc.).
 */
export async function bootstrapService(
  rootModule: Type<unknown>,
  options: {
    name: string;
    port: number;
    /**
     * Rutas que reciben el cuerpo crudo (Buffer en req.body, sin parsear ni descomprimir), p. ej. la
     * ingesta de Application Insights: NDJSON gzip etiquetado como application/json que el parser JSON
     * de Nest rechazaría antes de llegar al controlador.
     */
    rawBodyRoutes?: string[];
  },
) {
  const app = await NestFactory.create<NestExpressApplication>(rootModule, { bufferLogs: false });
  app.enableCors(corsOptions);
  if (options.rawBodyRoutes?.length) app.use(options.rawBodyRoutes, rawBody(RAW_BODY_LIMIT));
  app.use(compression());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? options.port);
  await app.listen(port);
  const logger = new Logger(options.name);
  logger.log(`Listening on http://localhost:${port} · config dir ${app.get(ConfigStore).dataDir}`);
  return app;
}

const RAW_BODY_LIMIT = 50 * 1024 * 1024;

/** Lee el cuerpo como Buffer y marca req._body para que los parsers de Nest/Express lo salten. */
function rawBody(limit: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST' && req.method !== 'PUT') return next();
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        res.status(413).json({ message: `Body larger than ${limit} bytes` });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      (req as Request & { _body?: boolean })._body = true;
      req.body = Buffer.concat(chunks);
      next();
    });
    req.on('error', next);
  };
}
