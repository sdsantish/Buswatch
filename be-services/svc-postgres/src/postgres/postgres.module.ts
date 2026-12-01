import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { PostgresConfigService } from './postgres.config.js';
import { PostgresController } from './postgres.controller.js';
import { PostgresService } from './postgres.service.js';

/** PG Quick Inspector: esquemas, tablas paginadas con filtros y SQL runner (/api/postgres). */
@Module({
  controllers: [PostgresController, createConfigController('api/postgres', PostgresConfigService)],
  providers: [PostgresConfigService, PostgresService],
})
export class PostgresModule {}
