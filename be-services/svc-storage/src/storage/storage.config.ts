import { Injectable } from '@nestjs/common';
import { BlobServiceClient } from '@azure/storage-blob';
import { IsNotEmpty, IsString, IsUrl } from 'class-validator';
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
}

export type StorageConfig = InstanceType<typeof StorageConfigDto>;

@Injectable()
export class StorageConfigService extends HotConfigService<StorageConfig> {
  private current?: BlobServiceClient;

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('storage', 'storage', StorageConfigDto, store, realtime);
  }

  protected defaults(): StorageConfig {
    return {
      connectionString: process.env.AZURITE_CONNECTION_STRING || AZURITE_CONNECTION_STRING,
      publicBlobEndpoint: process.env.AZURITE_PUBLIC_BLOB_ENDPOINT ?? 'http://127.0.0.1:10000/devstoreaccount1',
    };
  }

  get client(): BlobServiceClient {
    if (!this.current) throw new Error('Blob client is not configured');
    return this.current;
  }

  get publicBlobEndpoint(): string {
    return this.config.publicBlobEndpoint.replace(/\/$/, '');
  }

  protected async onConfigReload(next: StorageConfig): Promise<void> {
    // BlobServiceClient es HTTP sin conexiones persistentes: basta con reemplazarlo.
    // fromConnectionString valida el formato; si falla, HotConfigService hace rollback.
    this.current = BlobServiceClient.fromConnectionString(next.connectionString);
  }

  protected async dispose(): Promise<void> {
    this.current = undefined;
  }
}
