import { Injectable } from '@nestjs/common';
import { DockerOrchestratorService, type StackDefinition, type StackResult } from '@buswatch/shared-backend';
import type { ContainerSpecDto, ServicePreset } from './infra.dto.js';
import { InfraConfigService } from './infra.config.js';

export type EnsureServiceResult = StackResult;

/**
 * Pilas de cada módulo de Buswatch. "creatable: false" indica que el contenedor necesita archivos
 * montados (p. ej. el config.json del emulador): si no existe, se crea vía docker compose.
 */
const PRESETS: Record<ServicePreset, Omit<StackDefinition, 'compose' | 'name'>> = {
  'service-bus': {
    ready: { url: 'http://{host}:5300/health', accept: (status) => status === 200 },
    containers: [
      { containerName: 'buswatch-mssql', image: 'mcr.microsoft.com/mssql/server:2022-latest', ports: {}, waitForPorts: [], creatable: false },
      {
        containerName: 'buswatch-servicebus',
        image: 'mcr.microsoft.com/azure-messaging/servicebus-emulator:latest',
        ports: { '5672': '5672', '5300': '5300' },
        creatable: false,
      },
    ],
  },
  storage: {
    // Sin credenciales Azurite responde 403: basta con que conteste HTTP.
    ready: { url: 'http://{host}:10000/devstoreaccount1?comp=list', accept: (status) => status < 500 },
    containers: [
      {
        containerName: 'buswatch-azurite',
        image: 'mcr.microsoft.com/azure-storage/azurite:latest',
        ports: { '10000': '10000', '10001': '10001', '10002': '10002' },
        cmd: [
          'azurite',
          '--blobHost', '0.0.0.0', '--blobPort', '10000',
          '--queueHost', '0.0.0.0', '--queuePort', '10001',
          '--tableHost', '0.0.0.0', '--tablePort', '10002',
          '--location', '/data', '--loose', '--skipApiVersionCheck',
        ],
        binds: ['buswatch_azurite-data:/data'],
        waitForPorts: [10000],
        creatable: true,
      },
    ],
  },
};

@Injectable()
export class InfraService {
  constructor(
    private readonly docker: DockerOrchestratorService,
    private readonly config: InfraConfigService,
  ) {}

  ensurePreset(service: ServicePreset): Promise<EnsureServiceResult> {
    const compose = this.config.config.composeFiles[service];
    const preset = PRESETS[service];
    return this.docker.ensureStack({
      name: service,
      ...preset,
      // El volumen de Azurite es configurable (AZURITE_VOLUME) para compartir datos con un Azurite existente.
      containers: preset.containers.map((container) =>
        service === 'storage' ? { ...container, binds: [`${this.config.config.azuriteVolume}:/data`] } : container,
      ),
      compose: compose?.file ? { file: compose.file, service: compose.service || undefined } : undefined,
    });
  }

  async ensureCustom(spec: ContainerSpecDto): Promise<EnsureServiceResult> {
    const started = Date.now();
    const result = await this.docker.ensureContainerRunning(spec);
    return {
      service: spec.containerName,
      status: result.status,
      strategy: 'docker',
      containers: [{ containerName: result.containerName, status: result.status, containerId: result.containerId }],
      elapsedMs: Date.now() - started,
    };
  }
}
