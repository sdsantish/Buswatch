import { Injectable } from '@nestjs/common';
import { BlobServiceClient } from '@azure/storage-blob';
import { IsBoolean, IsInt, IsNotEmpty, IsString, IsUrl, Max, Min } from 'class-validator';
import { resolve } from 'node:path';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

/** Cuenta de desarrollo bien conocida de Azurite (no es un secreto). */
const AZURITE_CONNECTION_STRING =
  'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;' +
  'AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;' +
  'BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;';

export class StorageConfigDto {
  @IsString()
  @IsNotEmpty()
  connectionString!: string;

  /** URL de la cuenta vista desde el navegador (para las URLs SAS copiadas). */
  @IsUrl({ require_tld: false, require_protocol: true })
  publicBlobEndpoint!: string;

  /** Contenedor de "Spin Up Azurite" (si no existe, se reutiliza uno de la misma imagen o se crea). */
  @IsString()
  @IsNotEmpty()
  containerName!: string;

  @IsString()
  @IsNotEmpty()
  image!: string;

  /** docker-compose de respaldo cuando la API de Docker no responde ('' = sin compose). */
  @IsString()
  composeFile!: string;

  @IsString()
  composeService!: string;

  /** Volumen de datos si Buswatch crea el contenedor (el mismo que usa docker-compose: AZURITE_VOLUME). */
  @IsString()
  @IsNotEmpty()
  dataVolume!: string;

  /**
   * HTTPS proxy in front of Azurite Blob and Queue that requires an Entra token (managed identity or app
   * registration) and checks its role assignments, like Azure RBAC. Apps point their account URL to it.
   */
  @IsBoolean()
  rbacProxyEnabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(65_535)
  rbacProxyBlobPort!: number;

  @IsInt()
  @Min(1)
  @Max(65_535)
  rbacProxyQueuePort!: number;

  /** Base URL of the Identity & Gateway backend (JWKS and role assignments). */
  @IsUrl({ require_tld: false, require_protocol: true })
  identityUrl!: string;
}

export type StorageConfig = InstanceType<typeof StorageConfigDto>;

@Injectable()
export class StorageConfigService extends HotConfigService<StorageConfig> {
  private current?: BlobServiceClient;
  private readonly listeners = new Set<(next: StorageConfig, previous?: StorageConfig) => Promise<void> | void>();

  /** Lets other providers (the RBAC proxy) react to config changes; errors roll the change back. */
  onChange(listener: (next: StorageConfig, previous?: StorageConfig) => Promise<void> | void): void {
    this.listeners.add(listener);
  }

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('storage', 'storage', StorageConfigDto, store, realtime);
  }

  protected defaults(): StorageConfig {
    return {
      connectionString: process.env.AZURITE_CONNECTION_STRING || AZURITE_CONNECTION_STRING,
      publicBlobEndpoint: process.env.AZURITE_PUBLIC_BLOB_ENDPOINT ?? 'http://127.0.0.1:10000/devstoreaccount1',
      containerName: process.env.AZURITE_CONTAINER_NAME ?? 'buswatch-azurite',
      image: process.env.AZURITE_IMAGE ?? 'mcr.microsoft.com/azure-storage/azurite:latest',
      composeFile: process.env.AZURITE_COMPOSE_FILE ?? resolve('../docker-compose.yml'),
      composeService: process.env.AZURITE_COMPOSE_SERVICE ?? 'buswatch-azurite',
      dataVolume: process.env.AZURITE_VOLUME || 'buswatch_azurite-data',
      rbacProxyEnabled: process.env.STORAGE_RBAC_PROXY !== 'false',
      rbacProxyBlobPort: Number(process.env.STORAGE_RBAC_PROXY_BLOB_PORT ?? 10_100),
      rbacProxyQueuePort: Number(process.env.STORAGE_RBAC_PROXY_QUEUE_PORT ?? 10_101),
      identityUrl: process.env.STORAGE_IDENTITY_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
    };
  }

  get client(): BlobServiceClient {
    if (!this.current) throw new Error('Blob client is not configured');
    return this.current;
  }

  get publicBlobEndpoint(): string {
    return this.config.publicBlobEndpoint.replace(/\/$/, '');
  }

  protected async onConfigReload(next: StorageConfig, previous?: StorageConfig): Promise<void> {
    // BlobServiceClient es HTTP sin conexiones persistentes: basta con reemplazarlo.
    // fromConnectionString valida el formato; si falla, HotConfigService hace rollback.
    this.current = BlobServiceClient.fromConnectionString(next.connectionString);
    for (const listener of this.listeners) await listener(next, previous);
  }

  protected async dispose(): Promise<void> {
    this.current = undefined;
  }
}
