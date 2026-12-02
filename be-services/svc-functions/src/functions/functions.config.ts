import { Injectable } from '@nestjs/common';
import { IsInt, IsNotEmpty, IsString, IsUrl, Max, MaxLength, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class FunctionsConfigDto {
  /** Tiempo máximo de cada llamada a un host de Functions (admin o HTTP). */
  @IsInt()
  @Min(500)
  @Max(120_000)
  requestTimeoutMs!: number;

  /** Cada cuánto la UI consulta /admin/host/status de cada host. */
  @IsInt()
  @Min(1000)
  @Max(60_000)
  statusPollMs!: number;

  /**
   * Build de las apps Java/Maven antes de func start. azure-functions:package explícito: genera
   * target/azure-functions/<app> aunque el pom no ate el plugin a la fase package.
   */
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  mavenBuildCommand!: string;

  /** Azure Functions Core Tools. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  funcCommand!: string;

  /** Cuánto esperar a que el host responda /admin/host/status antes de darlo por fallido. */
  @IsInt()
  @Min(10_000)
  @Max(900_000)
  startTimeoutMs!: number;

  /** Líneas de log que se guardan por app. */
  @IsInt()
  @Min(100)
  @Max(20_000)
  logLines!: number;

  /** Identity & Gateway base URL: local Function Apps get IDENTITY_ENDPOINT=<identityUrl>/msi/token. */
  @IsUrl({ require_tld: false, require_protocol: true })
  identityUrl!: string;

  /** Key Vault (svc-vault) that resolves @Microsoft.KeyVault(...) references in the apps' settings. */
  @IsUrl({ require_tld: false, require_protocol: true })
  vaultUrl!: string;

  /** Telemetry receiver: local Function Apps get an APPLICATIONINSIGHTS_CONNECTION_STRING pointing at <telemetryUrl>/ai/. */
  @IsUrl({ require_tld: false, require_protocol: true })
  telemetryUrl!: string;
}

export type FunctionsConfig = InstanceType<typeof FunctionsConfigDto>;

@Injectable()
export class FunctionsConfigService extends HotConfigService<FunctionsConfig> {
  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('functions', 'functions', FunctionsConfigDto, store, realtime);
  }

  protected defaults(): FunctionsConfig {
    return {
      requestTimeoutMs: Number(process.env.FUNCTIONS_REQUEST_TIMEOUT_MS ?? 10_000),
      statusPollMs: Number(process.env.FUNCTIONS_STATUS_POLL_MS ?? 5000),
      mavenBuildCommand: process.env.FUNCTIONS_MAVEN_BUILD ?? 'mvn package azure-functions:package -DskipTests',
      funcCommand: process.env.FUNCTIONS_FUNC_COMMAND ?? 'func',
      startTimeoutMs: Number(process.env.FUNCTIONS_START_TIMEOUT_MS ?? 180_000),
      logLines: Number(process.env.FUNCTIONS_LOG_LINES ?? 2000),
      identityUrl: process.env.FUNCTIONS_IDENTITY_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
      vaultUrl: process.env.FUNCTIONS_VAULT_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
      telemetryUrl: process.env.FUNCTIONS_TELEMETRY_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
    };
  }

  // Sin clientes persistentes: cada llamada lee el timeout vigente.
  protected async onConfigReload(): Promise<void> {}

  protected async dispose(): Promise<void> {}
}
