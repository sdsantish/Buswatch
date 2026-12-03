import { Injectable } from '@nestjs/common';
import { IsIn, IsObject, IsString } from 'class-validator';
import { resolve } from 'node:path';
import { ConfigStore, DockerOrchestratorService, HotConfigService, RealtimeService, type DockerSettings } from '@buswatch/shared-backend';

export interface ComposeTarget {
  /** Ruta al docker-compose.yml ('' = sin compose para este servicio). */
  file: string;
  /** Servicio a levantar ('' = todos los del archivo). */
  service: string;
}

export class InfraConfigDto {
  /** '' = autodetección (npipe en Windows, /var/run/docker.sock en Linux/Mac, o DOCKER_HOST). */
  @IsString()
  dockerHost!: string;

  @IsIn(['auto', 'docker', 'wsl'])
  composeCommand!: DockerSettings['composeCommand'];

  @IsString()
  wslDistro!: string;

  /** Host donde se comprueban los puertos publicados ('' = autodetección). */
  @IsString()
  probeHost!: string;

  /** docker-compose por servicio de Buswatch, para crear su infraestructura si no existe. */
  @IsObject()
  composeFiles!: Record<string, ComposeTarget>;

  /** Volumen de Azurite si el preset storage crea el contenedor (el mismo de docker-compose: AZURITE_VOLUME). */
  @IsString()
  azuriteVolume!: string;
}

export type InfraConfig = InstanceType<typeof InfraConfigDto>;

@Injectable()
export class InfraConfigService extends HotConfigService<InfraConfig> {
  constructor(
    store: ConfigStore,
    realtime: RealtimeService,
    private readonly docker: DockerOrchestratorService,
  ) {
    super('infra', 'infra', InfraConfigDto, store, realtime);
  }

  protected defaults(): InfraConfig {
    return {
      dockerHost: process.env.DOCKER_HOST ?? '',
      composeCommand: (process.env.BUSWATCH_COMPOSE_COMMAND as DockerSettings['composeCommand']) ?? 'auto',
      wslDistro: process.env.BUSWATCH_WSL_DISTRO ?? '',
      probeHost: process.env.BUSWATCH_PROBE_HOST ?? '',
      azuriteVolume: process.env.AZURITE_VOLUME || 'buswatch_azurite-data',
      composeFiles: {
        // El compose de azure-local (desde be-services/ está en el directorio padre).
        'service-bus': { file: resolve(process.env.BUSWATCH_COMPOSE_FILE ?? '../docker-compose.yml'), service: 'buswatch-servicebus' },
        storage: { file: resolve(process.env.BUSWATCH_COMPOSE_FILE ?? '../docker-compose.yml'), service: 'buswatch-azurite' },
      },
    };
  }

  protected async onConfigReload(next: InfraConfig): Promise<void> {
    for (const [id, target] of Object.entries(next.composeFiles)) {
      if (typeof target?.file !== 'string' || typeof target?.service !== 'string') {
        throw new Error(`composeFiles.${id} must be { file: string, service: string }`);
      }
    }
    this.docker.configure({
      dockerHost: next.dockerHost,
      composeCommand: next.composeCommand,
      wslDistro: next.wslDistro,
      probeHost: next.probeHost,
    });
  }

  protected async dispose(): Promise<void> {}
}
