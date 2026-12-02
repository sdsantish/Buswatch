import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { SandboxConfigService } from './sandbox.config.js';
import { MockController, SandboxAdminController } from './sandbox.controller.js';
import { SandboxLogService } from './sandbox-log.service.js';
import { SandboxSenderService } from './sandbox-sender.service.js';
import { SandboxStateService } from './sandbox-state.service.js';

/** APIs externas simuladas (/mock/{namespace}/*) y cliente HTTP con entornos (/api/sandbox/send), también como callbacks de los mocks. */
@Module({
  controllers: [MockController, SandboxAdminController, createConfigController('api/sandbox', SandboxConfigService)],
  providers: [SandboxConfigService, SandboxStateService, SandboxLogService, SandboxSenderService],
})
export class SandboxModule {}
