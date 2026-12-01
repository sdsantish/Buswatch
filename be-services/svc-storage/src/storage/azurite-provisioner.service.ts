import { Injectable, Logger } from '@nestjs/common';
import { allowedOrigins, DockerOrchestratorService, type StackResult } from '@buswatch/shared-backend';
import { StorageConfigService } from './storage.config.js';

const AZURITE_PORTS = { '10000/tcp': '10000', '10001/tcp': '10001', '10002/tcp': '10002' };

/** Comando de Azurite: escucha en todas las interfaces y persiste en el volumen /data. */
const AZURITE_CMD = [
  'azurite',
  '--blobHost', '0.0.0.0', '--blobPort', '10000',
  '--queueHost', '0.0.0.0', '--queuePort', '10001',
  '--tableHost', '0.0.0.0', '--tablePort', '10002',
  '--location', '/data', '--loose', '--skipApiVersionCheck',
];

/**
 * "Spin Up Azurite" y CORS del servicio Blob. Al arrancar el contenedor configura CORS para que el
 * shell, los remotes y nginx puedan usar directamente las URLs SAS desde el navegador.
 */
@Injectable()
export class AzuriteProvisionerService {
  private readonly logger = new Logger(AzuriteProvisionerService.name);

  constructor(
    private readonly hot: StorageConfigService,
    private readonly docker: DockerOrchestratorService,
  ) {}

  async ensureUp(): Promise<StackResult & { cors: { applied: boolean; origins: string[]; error?: string } }> {
    const config = this.hot.config;
    const result = await this.docker.ensureStack({
      name: 'storage',
      progressRoom: 'storage',
      // Endpoint Blob tal como lo ve el backend; sin credenciales Azurite responde 403: basta con que conteste.
      ready: { url: `${this.hot.client.url.replace(/\/$/, '')}?comp=list`, accept: (status) => status < 500 },
      compose: config.composeFile ? { file: config.composeFile, service: config.composeService || undefined } : undefined,
      containers: [
        {
          containerName: config.containerName,
          image: config.image,
          ports: AZURITE_PORTS,
          cmd: AZURITE_CMD,
          // Mismo volumen que el servicio buswatch-azurite de docker-compose.yml (proyecto "buswatch").
          binds: ['buswatch_azurite-data:/data'],
          waitForPorts: [10000],
          creatable: true,
        },
      ],
    });
    return { ...result, cors: await this.applyCors() };
  }

  /** Reglas CORS del servicio Blob (orígenes de Buswatch). */
  async applyCors(): Promise<{ applied: boolean; origins: string[]; error?: string }> {
    const origins = allowedOrigins();
    try {
      await this.hot.client.setProperties({
        cors: [
          {
            allowedOrigins: origins.join(','),
            allowedMethods: 'GET,HEAD,PUT,POST,DELETE,OPTIONS,MERGE',
            allowedHeaders: '*',
            exposedHeaders: '*',
            maxAgeInSeconds: 3600,
          },
        ],
      });
      return { applied: true, origins };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not apply CORS: ${message}`);
      return { applied: false, origins, error: message };
    }
  }

  async currentCors() {
    const properties = await this.hot.client.getProperties();
    return properties.cors ?? [];
  }
}
