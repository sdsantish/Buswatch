import { Injectable } from '@nestjs/common';
import { IsBoolean, IsInt, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class GatewayConfigDto {
  /** Segmento de tenant de las rutas /entra/{tenant}/... y claim tid. */
  @IsString()
  @Matches(/^[A-Za-z0-9.-]{1,64}$/, { message: 'tenantId may contain letters, digits, "." and "-"' })
  tenantId!: string;

  /**
   * Base del issuer (iss) y de las URLs del discovery, p. ej. http://host.docker.internal:4000 cuando los
   * servicios validan desde contenedores. Vacía = la URL con la que llegó cada petición.
   */
  @IsString()
  @MaxLength(512)
  @Matches(/^(https?:\/\/[^\s/]+(:\d+)?)?$/, { message: 'issuerBaseUrl must be scheme://host[:port] or empty' })
  issuerBaseUrl!: string;

  /** Tiempo máximo de cada petición reenviada por el APIM local. */
  @IsInt()
  @Min(500)
  @Max(300_000)
  proxyTimeoutMs!: number;

  /**
   * Value apps must send in X-IDENTITY-HEADER to the local managed identity endpoint (/msi/token).
   * Buswatch sets it as IDENTITY_HEADER on the Function Apps it launches.
   */
  @IsString()
  @Matches(/^[A-Za-z0-9._-]{8,128}$/, { message: 'identityHeader must be 8-128 letters, digits, . _ or -' })
  identityHeader!: string;

  /** APIM over HTTPS too (local CA): for clients that require an https URL. */
  @IsBoolean()
  apimHttpsEnabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(65_535)
  apimHttpsPort!: number;

  /** Entradas que guarda cada log (tráfico y tokens). */
  @IsInt()
  @Min(50)
  @Max(10_000)
  logLimit!: number;
}

export type GatewayConfig = InstanceType<typeof GatewayConfigDto>;

@Injectable()
export class GatewayConfigService extends HotConfigService<GatewayConfig> {
  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('gateway', 'gateway', GatewayConfigDto, store, realtime);
  }

  protected defaults(): GatewayConfig {
    return {
      tenantId: process.env.GATEWAY_TENANT_ID ?? 'buswatch-local',
      issuerBaseUrl: process.env.GATEWAY_ISSUER_BASE_URL ?? '',
      proxyTimeoutMs: Number(process.env.GATEWAY_PROXY_TIMEOUT_MS ?? 30_000),
      identityHeader: process.env.GATEWAY_IDENTITY_HEADER || 'buswatch-local-identity',
      apimHttpsEnabled: process.env.GATEWAY_APIM_HTTPS !== 'false',
      apimHttpsPort: Number(process.env.GATEWAY_APIM_HTTPS_PORT ?? 10_443),
      logLimit: Number(process.env.GATEWAY_LOG_LIMIT ?? 500),
    };
  }

  private readonly listeners = new Set<(next: GatewayConfig, previous?: GatewayConfig) => Promise<void> | void>();

  /** Called after each reload (previous undefined at startup): the APIM HTTPS listener follows its port. */
  onChange(listener: (next: GatewayConfig, previous?: GatewayConfig) => Promise<void> | void): void {
    this.listeners.add(listener);
  }

  // Los servicios leen config en cada petición; solo el listener HTTPS del APIM se recrea.
  protected async onConfigReload(next: GatewayConfig, previous?: GatewayConfig): Promise<void> {
    for (const listener of this.listeners) await listener(next, previous);
  }

  protected async dispose(): Promise<void> {
    this.listeners.clear();
  }
}
