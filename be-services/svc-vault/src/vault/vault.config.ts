import { Injectable } from '@nestjs/common';
import { IsBoolean, IsInt, IsString, IsUrl, Matches, Max, MaxLength, Min } from 'class-validator';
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

  /**
   * Azure Key Vault data plane over HTTPS with Entra auth (challenge, managed identity token, Key Vault
   * Secrets User/Officer roles): the Key Vault SDK works unchanged with AZURE_KEYVAULT_URL=https://localhost:<port>/.
   */
  @IsBoolean()
  keyVaultHttpsEnabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(65_535)
  keyVaultHttpsPort!: number;

  /** Identity & Gateway (signing keys and role assignments). */
  @IsUrl({ require_tld: false, require_protocol: true })
  identityUrl!: string;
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
      keyVaultHttpsEnabled: process.env.VAULT_KEYVAULT_HTTPS !== 'false',
      keyVaultHttpsPort: Number(process.env.VAULT_KEYVAULT_HTTPS_PORT ?? 10_102),
      identityUrl: process.env.VAULT_IDENTITY_URL || process.env.BUSWATCH_SELF_URL || 'http://127.0.0.1:4000',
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
