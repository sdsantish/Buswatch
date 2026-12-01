import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { ConnectionsService } from './connections.service.js';
import { PostgresConfigService } from './postgres.config.js';
import { PostgresController } from './postgres.controller.js';
import { LiquibaseService } from './liquibase.service.js';

/** Databases: saved connections to PostgreSQL, SQL Server and MySQL; browse, edit rows, DDL and SQL (/api/postgres). */
@Module({
  controllers: [PostgresController, createConfigController('api/postgres', PostgresConfigService)],
  providers: [PostgresConfigService, ConnectionsService, LiquibaseService],
})
export class PostgresModule {}
