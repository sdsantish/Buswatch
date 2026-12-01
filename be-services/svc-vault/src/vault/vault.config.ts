import { Injectable } from '@nestjs/common';
import { IsBoolean, IsString, Matches, MaxLength } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class VaultConfigDto {
  /**
   * Como en App Configuration: un label hereda las claves de "default" que no redefine (exports y
   * endpoints de emulación con ?label=). Desactivado, cada label solo ve lo suyo.
   */
  @IsBoolean()
  inheritDefaultLabel!: boolean;

  /** Nombre del archivo de datos dentro de .buswatch-data. */
  @IsString()
  @MaxLength(120)
  @Matches(/^[A-Za-z0-9._-]+\.json$/, { message: 'fileName must be a plain *.json file name' })
  fileName!: string;
}

export type VaultConfig = InstanceType<typeof VaultConfigDto>;

@Injectable()
export class VaultConfigService extends HotConfigService<VaultConfig> {
  private readonly listeners = new Set<(next: VaultConfig, previous: VaultConfig | undefined) => Promise<void>>();

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('vault', 'vault', VaultConfigDto, store, realtime);
  }

  protected defaults(): VaultConfig {
    return {
      inheritDefaultLabel: (process.env.VAULT_INHERIT_DEFAULT_LABEL ?? 'true') !== 'false',
      fileName: process.env.VAULT_FILE ?? 'buswatch-vault.json',
    };
  }

  /** El store se suscribe para recargar el archivo cuando cambia fileName. */
  onChange(listener: (next: VaultConfig, previous: VaultConfig | undefined) => Promise<void>): void {
    this.listeners.add(listener);
  }

  protected async onConfigReload(next: VaultConfig, previous: VaultConfig | undefined): Promise<void> {
    for (const listener of this.listeners) await listener(next, previous);
  }

  protected async dispose(): Promise<void> {
    this.listeners.clear();
  }
}
