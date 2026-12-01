import { existsSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { IsInt, IsNotEmpty, IsString, IsUrl, Max, Min } from 'class-validator';
import { resolve } from 'node:path';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';
import { ServiceBusLinkPool } from '../adapters/azure/service-bus.link-pool.js';

/** Cadena pública y fija del emulador local (no es un secreto). */
const EMULATOR_CONNECTION_STRING =
  'Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;';

export class ServiceBusConfigDto {
  @IsString()
  @IsNotEmpty()
  connectionString!: string;

  /**
   * API de administración del emulador (puerto 5300, no el AMQP 5672): listar, crear y borrar colas, topics y
   * suscripciones en caliente.
   */
  @IsString()
  @IsNotEmpty()
  managementConnectionString!: string;

  /** config.json del emulador: de ahí sale la topología (colas, topics, suscripciones, sesiones). */
  @IsString()
  @IsNotEmpty()
  configPath!: string;

  @IsUrl({ require_tld: false, require_protocol: true })
  healthUrl!: string;

  /** Intervalo del live tail por WebSocket (sb:watch). */
  @IsInt()
  @Min(500)
  @Max(60_000)
  livePollMs!: number;

  @IsInt()
  @Min(1)
  @Max(100_000)
  countCap!: number;

  @IsInt()
  @Min(200)
  @Max(30_000)
  sessionTimeoutMs!: number;

  /** docker-compose del emulador para "Spin Up Emulator" cuando sus contenedores no existen ('' = sin compose). */
  @IsString()
  composeFile!: string;

  @IsString()
  composeService!: string;
}

export type ServiceBusConfig = InstanceType<typeof ServiceBusConfigDto>;

/** Gracia antes de cerrar el pool anterior: las operaciones en curso terminan con él. */
const CLOSE_GRACE_MS = 10_000;

@Injectable()
export class ServiceBusConfigService extends HotConfigService<ServiceBusConfig> {
  private current?: ServiceBusLinkPool;

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('service-bus', 'sb', ServiceBusConfigDto, store, realtime);
  }

  protected defaults(): ServiceBusConfig {
    return {
      connectionString: process.env.SERVICEBUS_CONNECTION_STRING || EMULATOR_CONNECTION_STRING,
      // Desde be-services/: el config.json y el compose del emulador están en la raíz de azure-local.
      // Topología propia (config.json, ignorado por git) o, en un clon nuevo, la de ejemplo: la misma que monta el emulador.
      managementConnectionString:
        process.env.SERVICEBUS_MANAGEMENT_CONNECTION_STRING ??
        'Endpoint=sb://localhost:5300;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;',
      configPath: resolve(process.env.SERVICEBUS_CONFIG_PATH ?? (existsSync(resolve('../config.json')) ? '../config.json' : '../config.example.json')),
      healthUrl: process.env.SERVICEBUS_HEALTH_URL ?? 'http://localhost:5300/health',
      livePollMs: Number(process.env.SERVICEBUS_LIVE_POLL_MS ?? 3000),
      countCap: Number(process.env.SERVICEBUS_COUNT_CAP ?? 1000),
      sessionTimeoutMs: Number(process.env.SERVICEBUS_SESSION_TIMEOUT_MS ?? 1500),
      composeFile: process.env.SERVICEBUS_COMPOSE_FILE ?? resolve('../docker-compose.yml'),
      composeService: process.env.SERVICEBUS_COMPOSE_SERVICE ?? 'buswatch-servicebus',
    };
  }

  /**
   * URL HTTP de la API de administración (http://host:5300/…). Responde en cuanto el emulador terminó de crear
   * sus entidades: sirve de respaldo cuando /health se queda en "unhealthy" aunque AMQP funcione.
   */
  get managementProbeUrl(): string {
    const endpoint = /Endpoint=sb:\/\/([^;/]+)/i.exec(this.config.managementConnectionString)?.[1] ?? 'localhost:5300';
    return `http://${endpoint.includes(':') ? endpoint : `${endpoint}:5300`}/$Resources/topics?api-version=2021-05&$top=1`;
  }

  /** Pool AMQP vigente (cliente + senders y receivers cacheados). */
  get pool(): ServiceBusLinkPool {
    if (!this.current) throw new Error('Service Bus client is not configured');
    return this.current;
  }

  /** Fuerza un cliente nuevo con la misma configuración (p. ej. tras levantar el emulador). */
  async reconnect(): Promise<void> {
    await this.swap(this.config.connectionString);
  }

  protected async onConfigReload(next: ServiceBusConfig, previous: ServiceBusConfig | undefined): Promise<void> {
    if (previous && previous.connectionString === next.connectionString && this.current) return;
    await this.swap(next.connectionString);
  }

  private async swap(connectionString: string): Promise<void> {
    // El constructor del cliente valida la cadena: si falla, HotConfigService hace rollback.
    const replacement = new ServiceBusLinkPool(connectionString);
    const old = this.current;
    this.current = replacement;
    if (old) setTimeout(() => void old.close(), CLOSE_GRACE_MS).unref();
  }

  protected async dispose(): Promise<void> {
    await this.current?.close();
  }
}
