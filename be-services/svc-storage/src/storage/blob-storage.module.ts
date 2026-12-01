import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { BlobStorageController } from './blob-storage.controller.js';
import { BlobStorageService } from './blob-storage.service.js';
import { StorageConfigService } from './storage.config.js';
import { AzuriteProvisionerService } from './azurite-provisioner.service.js';
import { RbacProxyController } from './rbac-proxy.controller.js';
import { RbacProxyService } from './rbac-proxy.service.js';

/** Dominio Storage (Azurite Blob): /api/storage/*, plus the HTTPS RBAC proxy for Blob and Queue. Lo montan svc-storage (:4002) y api-gateway. */
@Module({
  controllers: [BlobStorageController, RbacProxyController, createConfigController('api/storage', StorageConfigService)],
  providers: [StorageConfigService, BlobStorageService, AzuriteProvisionerService, RbacProxyService],
})
export class StorageModule {}
