import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { TelemetryBufferService } from './telemetry-buffer.service.js';
import { TelemetryConfigService } from './telemetry.config.js';
import { TelemetryController, TelemetryIngestController } from './telemetry.controller.js';

/** Receptor local de Application Insights (/v2/track) + visor /api/telemetry/*. */
@Module({
  controllers: [TelemetryIngestController, TelemetryController, createConfigController('api/telemetry', TelemetryConfigService)],
  providers: [TelemetryConfigService, TelemetryBufferService],
})
export class TelemetryModule {}
