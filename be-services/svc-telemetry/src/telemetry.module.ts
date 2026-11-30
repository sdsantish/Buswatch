import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import * as zlib from 'zlib';
import { TelemetryController } from './controllers/telemetry.controller';
import { TelemetryIngestService } from './services/telemetry-ingest.service';
import { TelemetryWebSocketService } from './services/telemetry-websocket.service';
import { HotConfigService } from './services/hot-config.service';

/**
 * Custom middleware to handle GZIP decompression and NDJSON parsing
 */
function gzipNdjsonMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'POST' || !req.path.includes('/track')) {
    return next();
  }

  // Collect raw body
  let rawBody = '';
  req.setEncoding('utf-8');

  req.on('data', chunk => {
    rawBody += chunk;
  });

  req.on('end', async () => {
    try {
      // Check if body is gzip-compressed
      const contentEncoding = req.headers['content-encoding'];
      let decompressed = rawBody;

      if (contentEncoding === 'gzip' || rawBody.startsWith('\x1f\x8b')) {
        const buffer = Buffer.from(rawBody, 'binary');
        decompressed = zlib.gunzipSync(buffer).toString('utf-8');
      }

      // Parse NDJSON or JSON
      const lines = decompressed.split('\n').filter(line => line.trim());
      const envelopes = [];

      for (const line of lines) {
        try {
          envelopes.push(JSON.parse(line));
        } catch (e) {
          console.warn(`Failed to parse NDJSON line: ${line}`);
        }
      }

      // Set body for controller
      (req as any).body = envelopes.length === 1 ? envelopes[0] : envelopes;
      next();
    } catch (error) {
      console.error('GZIP/NDJSON parsing error:', error);
      res.status(400).json({ error: 'Invalid gzip or NDJSON payload' });
    }
  });
}

@Module({
  controllers: [TelemetryController],
  providers: [TelemetryIngestService, TelemetryWebSocketService, HotConfigService],
  exports: [TelemetryIngestService, TelemetryWebSocketService, HotConfigService],
})
export class TelemetryModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(gzipNdjsonMiddleware).forRoutes('/v2/track', '/ai/v2/track');
  }
}
