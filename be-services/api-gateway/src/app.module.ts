import { Controller, Get, Module } from '@nestjs/common';
import { ROOMS, RealtimeService, SharedBackendModule } from '@buswatch/shared-backend';
import { ServiceBusModule } from '@buswatch/svc-service-bus';
import { StorageModule } from '@buswatch/svc-storage';
import { InfraModule } from '@buswatch/svc-infra';
import { FunctionsModule } from '@buswatch/svc-functions';
import { VaultModule } from '@buswatch/svc-vault';
import { PostgresModule } from '@buswatch/svc-postgres';
import { GatewayModule } from '@buswatch/svc-gateway';
import { SandboxModule } from '@buswatch/svc-sandbox';
import { TelemetryModule } from '@buswatch/svc-telemetry';
import { ContainerAppsModule } from '@buswatch/svc-container-apps';

/** Dominios montados en este proceso. Cada módulo nuevo (svc-*) se registra aquí. */
const DOMAINS = [
  { id: 'service-bus', prefix: '/api/service-bus', room: 'sb' },
  { id: 'storage', prefix: '/api/storage', room: 'storage' },
  { id: 'infra', prefix: '/api/infra', room: 'infra' },
  { id: 'functions', prefix: '/api/functions', room: 'functions' },
  { id: 'telemetry', prefix: '/api/telemetry', room: 'telemetry' },
  { id: 'vault', prefix: '/api/vault', room: 'vault' },
  { id: 'postgres', prefix: '/api/postgres', room: 'postgres' },
  { id: 'gateway', prefix: '/api/gateway', room: 'gateway' },
  { id: 'sandbox', prefix: '/api/sandbox', room: 'sandbox' },
  { id: 'container-apps', prefix: '/api/container-apps', room: 'container-apps' },
] as const;

@Controller('api')
class GatewayController {
  constructor(private readonly realtime: RealtimeService) {}

  /** Qué dominios atiende el gateway y cuántos clientes hay en cada sala del Hub. */
  @Get('gateway')
  async describe() {
    const rooms = Object.fromEntries(await Promise.all(ROOMS.map(async (room) => [room, await this.realtime.members(room)])));
    return { name: 'api-gateway', uptimeSeconds: Math.round(process.uptime()), domains: DOMAINS, rooms };
  }
}

/**
 * Gateway de desarrollo: todos los dominios en un solo proceso (menos RAM) y un único WebSocket Hub.
 * En producción cada svc-* puede desplegarse aparte con su propio main.ts.
 */
@Module({
  imports: [SharedBackendModule, ServiceBusModule, StorageModule, InfraModule, FunctionsModule, TelemetryModule, VaultModule, PostgresModule, GatewayModule, SandboxModule, ContainerAppsModule],
  controllers: [GatewayController],
})
export class GatewayAppModule {}
