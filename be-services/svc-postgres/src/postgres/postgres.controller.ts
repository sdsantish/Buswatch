import { Body, Controller, Get, HttpCode, Post, ServiceUnavailableException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { PostgresConfigService } from './postgres.config.js';
import { SqlQueryDto, TableQueryDto } from './postgres.dto.js';
import { PostgresService } from './postgres.service.js';

@Controller('api/postgres')
export class PostgresController {
  constructor(
    private readonly postgres: PostgresService,
    private readonly hot: PostgresConfigService,
    private readonly docker: DockerOrchestratorService,
  ) {}

  @Get('status')
  status() {
    return this.postgres.status();
  }

  @Get('schema')
  schema() {
    return this.postgres.schema();
  }

  @Post('table')
  @HttpCode(200)
  table(@Body() dto: TableQueryDto) {
    return this.postgres.table(dto);
  }

  @Post('query')
  @HttpCode(200)
  query(@Body() dto: SqlQueryDto) {
    return this.postgres.run(dto);
  }

  /** Arranca el contenedor configurado (containerName) y espera a que acepte consultas. */
  @Post('start')
  @HttpCode(200)
  async start() {
    const started = Date.now();
    const containerName = this.hot.config.containerName;
    // Misma forma que /api/infra/ensure-service (EnsureServiceResult) para el SpinUpButton del SDK.
    if ((await this.postgres.status()).connected) {
      return { service: 'postgres', status: 'already-running', strategy: 'probe', containers: [{ containerName, status: 'already-running' }], elapsedMs: Date.now() - started };
    }
    try {
      await this.docker.containerAction(this.hot.config.containerName, 'start');
    } catch (error) {
      throw new ServiceUnavailableException(`Could not start ${this.hot.config.containerName}: ${(error as Error).message} (Docker endpoint ${this.docker.endpoint()})`);
    }
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const status = await this.postgres.status();
      if (status.connected) return { service: 'postgres', status: 'started', strategy: 'docker', containers: [{ containerName, status: 'started' }], elapsedMs: Date.now() - started };
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new ServiceUnavailableException(`${this.hot.config.containerName} started but PostgreSQL did not accept connections within 30 s`);
  }
}
