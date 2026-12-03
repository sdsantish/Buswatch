import { Injectable } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class SandboxConfigDto {
  /** Entradas que guarda el log de tráfico. */
  @IsInt()
  @Min(50)
  @Max(10_000)
  logLimit!: number;

  /** Tiempo máximo de un webhook saliente. */
  @IsInt()
  @Min(500)
  @Max(300_000)
  dispatchTimeoutMs!: number;

  /** Tope de la latencia simulada de un escenario. */
  @IsInt()
  @Min(0)
  @Max(300_000)
  maxLatencyMs!: number;
}

export type SandboxConfig = InstanceType<typeof SandboxConfigDto>;

@Injectable()
export class SandboxConfigService extends HotConfigService<SandboxConfig> {
  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('sandbox', 'sandbox', SandboxConfigDto, store, realtime);
  }

  protected defaults(): SandboxConfig {
    return {
      logLimit: Number(process.env.SANDBOX_LOG_LIMIT ?? 500),
      dispatchTimeoutMs: Number(process.env.SANDBOX_DISPATCH_TIMEOUT_MS ?? 30_000),
      maxLatencyMs: Number(process.env.SANDBOX_MAX_LATENCY_MS ?? 30_000),
    };
  }

  protected async onConfigReload(): Promise<void> {}

  protected async dispose(): Promise<void> {}
}
