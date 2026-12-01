import { Injectable } from '@nestjs/common';
import { IsInt, IsNotEmpty, IsString, IsUrl, Max, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class ContainerAppsConfigDto {
  /**
   * Host where the replicas' published ports are reachable from this backend. 127.0.0.1 when the backend
   * runs on the host; host.docker.internal when the backend itself runs in a container.
   */
  @IsString()
  @IsNotEmpty()
  upstreamHost!: string;

  /** First port tried when an app with external ingress has no exposed host port. */
  @IsInt()
  @Min(1024)
  @Max(65_000)
  ingressPortStart!: number;

  /** Highest replica count the API accepts per app. */
  @IsInt()
  @Min(1)
  @Max(20)
  maxReplicas!: number;

  /** How long a revision may take to have every replica running (pull and build excluded). */
  @IsInt()
  @Min(5_000)
  @Max(600_000)
  startTimeoutMs!: number;

  /** Identity & Gateway as seen from this backend: it provides IDENTITY_HEADER. */
  @IsUrl({ require_tld: false, require_protocol: true })
  identityUrl!: string;

  /**
   * Managed identity endpoint as seen from the replicas (IDENTITY_ENDPOINT, as Azure Container Apps
   * injects it). Empty = the identityUrl port on host.docker.internal.
   */
  @IsString()
  replicaIdentityEndpoint!: string;

  /** Base URL of Key Vault (svc-vault) used to resolve secret references when a revision starts. */
  @IsUrl({ require_tld: false, require_protocol: true })
  vaultUrl!: string;
}

export type ContainerAppsConfig = InstanceType<typeof ContainerAppsConfigDto>;

@Injectable()
export class ContainerAppsConfigService extends HotConfigService<ContainerAppsConfig> {
  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('container-apps', 'container-apps', ContainerAppsConfigDto, store, realtime);
  }

  protected defaults(): ContainerAppsConfig {
    const inDocker = Boolean(process.env.BUSWATCH_DATA_DIR?.startsWith('/'));
    return {
      upstreamHost: process.env.CONTAINER_APPS_UPSTREAM_HOST ?? (inDocker ? 'host.docker.internal' : '127.0.0.1'),
      ingressPortStart: Number(process.env.CONTAINER_APPS_INGRESS_PORT_START ?? 18_080),
      maxReplicas: Number(process.env.CONTAINER_APPS_MAX_REPLICAS ?? 5),
      startTimeoutMs: Number(process.env.CONTAINER_APPS_START_TIMEOUT_MS ?? 60_000),
      vaultUrl: process.env.CONTAINER_APPS_VAULT_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
      identityUrl: process.env.CONTAINER_APPS_IDENTITY_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
      replicaIdentityEndpoint: process.env.CONTAINER_APPS_REPLICA_IDENTITY_ENDPOINT ?? '',
    };
  }

  // Every operation reads the config when it runs; the ingress listeners only depend on per-app ports.
  protected async onConfigReload(): Promise<void> {}

  protected async dispose(): Promise<void> {}
}
