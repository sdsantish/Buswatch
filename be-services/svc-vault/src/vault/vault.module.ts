import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { AppConfigController, KeyVaultController, VaultAdminController } from './vault.controller.js';
import { VaultConfigService } from './vault.config.js';
import { VaultStoreService } from './vault-store.service.js';
import { KeyVaultHttpsService } from './keyvault-https.service.js';

/** Secretos y feature flags: administración (/api/vault), Key Vault (/kv/secrets) y App Configuration (/appconfig/kv). */
@Module({
  controllers: [VaultAdminController, KeyVaultController, AppConfigController, createConfigController('api/vault', VaultConfigService)],
  providers: [VaultConfigService, VaultStoreService, KeyVaultHttpsService],
})
export class VaultModule {}
