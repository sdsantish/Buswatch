import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { BlobStorageController } from './blob-storage.controller.js';
import { BlobStorageService } from './blob-storage.service.js';
import { StorageConfigService } from './storage.config.js';

/** Dominio Storage (Azurite Blob): /api/storage/*. Lo montan svc-storage (:4002) y api-gateway. */
@Module({
  controllers: [BlobStorageController, createConfigController('api/storage', StorageConfigService)],
  providers: [StorageConfigService, BlobStorageService],
})
export class StorageModule {}
