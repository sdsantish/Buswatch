import { Injectable } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class TelemetryConfigDto {
  /** Cuántos items guarda el buffer circular en memoria. */
  @IsInt()
  @Min(100)
  @Max(50_000)
  bufferSize!: number;

  /** InstrumentationKey que se pone en la connection string (el receptor acepta cualquiera). */
  @IsString()
  @Matches(/^[0-9a-fA-F-]{36}$/, { message: 'instrumentationKey must be a GUID' })
  instrumentationKey!: string;

  /**
   * URL base con la que las apps llegan a este backend (p. ej. http://host.docker.internal:4000 desde
   * un contenedor). Vacía = la que usó el navegador para llegar a la API.
   */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^(https?:\/\/[^\s]+)?$/, { message: 'publicBaseUrl must be an http(s) URL or empty' })
  publicBaseUrl!: string;
}

export type TelemetryConfig = InstanceType<typeof TelemetryConfigDto>;

@Injectable()
export class TelemetryConfigService extends HotConfigService<TelemetryConfig> {
  private readonly listeners = new Set<(config: TelemetryConfig) => void>();

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('telemetry', 'telemetry', TelemetryConfigDto, store, realtime);
  }

  protected defaults(): TelemetryConfig {
    return {
      bufferSize: Number(process.env.TELEMETRY_BUFFER_SIZE ?? 1000),
      instrumentationKey: process.env.TELEMETRY_INSTRUMENTATION_KEY ?? '00000000-0000-0000-0000-000000000000',
      publicBaseUrl: process.env.TELEMETRY_PUBLIC_BASE_URL ?? '',
    };
  }

  /** El buffer se suscribe para recortarse cuando cambia bufferSize. */
  onChange(listener: (config: TelemetryConfig) => void): void {
    this.listeners.add(listener);
  }

  protected async onConfigReload(next: TelemetryConfig): Promise<void> {
    for (const listener of this.listeners) listener(next);
  }

  protected async dispose(): Promise<void> {
    this.listeners.clear();
  }
}
