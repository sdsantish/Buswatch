import { Global, Module } from '@nestjs/common';
import { DockerOrchestratorService } from './docker/docker-orchestrator.service.js';
import { ConfigStore } from './hot-config/config-store.js';
import { RealtimeHubGateway } from './realtime/realtime-hub.gateway.js';
import { RealtimeService } from './realtime/realtime.service.js';
import { RequestTelemetryService } from './telemetry/request-telemetry.service.js';

/**
 * Infraestructura común a todos los servicios: WebSocket Hub, persistencia de configuración en
 * caliente y orquestación Docker. Global: se importa una vez en el módulo raíz de cada proceso
 * (api-gateway o svc-*), y los módulos de dominio inyectan sus servicios sin importarlo.
 */
@Global()
@Module({
  providers: [RealtimeHubGateway, RealtimeService, ConfigStore, DockerOrchestratorService, RequestTelemetryService],
  exports: [RealtimeService, ConfigStore, DockerOrchestratorService, RequestTelemetryService],
})
export class SharedBackendModule {}
