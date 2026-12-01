import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { SandboxConfigService } from './sandbox.config.js';
import { MockController, SandboxAdminController } from './sandbox.controller.js';
import { SandboxLogService } from './sandbox-log.service.js';
import { SandboxStateService } from './sandbox-state.service.js';

/** APIs externas simuladas (/mock/{namespace}/*) y webhooks salientes (/api/sandbox/dispatch). */
@Module({
  controllers: [MockController, SandboxAdminController, createConfigController('api/sandbox', SandboxConfigService)],
  providers: [SandboxConfigService, SandboxStateService, SandboxLogService],
})
export class SandboxModule {}
