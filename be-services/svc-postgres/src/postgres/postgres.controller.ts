import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ConnectionsService } from './connections.service.js';
import { LiquibaseService } from './liquibase.service.js';
import { checkName, ENGINES } from './drivers/driver.js';
import { AddColumnDto, ConnectionDto, DropColumnDto, LiquibaseRunDto, ImportConnectionsDto, NameDto, RowDto, SchemaDto, SqlQueryDto, TableDto, TableQueryDto, TableRefDto } from './postgres.dto.js';

/** /api/postgres: saved connections (PostgreSQL, SQL Server, MySQL), browsing, SQL console, row edits and DDL. */
@Controller('api/postgres')
export class PostgresController {
  constructor(
    private readonly connections: ConnectionsService,
    private readonly liquibase: LiquibaseService,
  ) {}

  // ---------------------------------------------------------------- connections

  @Get('connections')
  list() {
    return {
      engines: ENGINES,
      connections: this.connections.list().map((connection) => {
        const driver = this.connections.driver(connection.id);
        return { ...connection, supportsSchemas: driver.supportsSchemas, types: driver.types };
      }),
    };
  }

  @Post('connections')
  create(@Body() dto: ConnectionDto) {
    return this.connections.upsert(dto);
  }

  @Put('connections/:id')
  update(@Param('id') id: string, @Body() dto: ConnectionDto) {
    return this.connections.upsert(dto, id);
  }

  @Delete('connections/:id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.connections.remove(id);
  }

  /** Workspace export / import of the connections. */
  @Get('state')
  state() {
    return { connections: this.connections.list() };
  }

  @Put('state')
  async replace(@Body() dto: ImportConnectionsDto) {
    await this.connections.replace(dto.connections);
    return { connections: this.connections.list() };
  }

  @Get('connections/:id/status')
  status(@Param('id') id: string) {
    return this.connections.status(id);
  }

  @Post('connections/:id/start')
  @HttpCode(200)
  start(@Param('id') id: string) {
    return this.connections.start(id);
  }

  // ---------------------------------------------------------------- browse and query

  @Get('connections/:id/databases')
  async databases(@Param('id') id: string) {
    return { databases: await this.connections.driver(id).databases() };
  }

  @Get('connections/:id/schemas')
  async schemas(@Param('id') id: string, @Query('database') database: string) {
    return { schemas: await this.connections.driver(id).schemas(database || this.connections.find(id).database) };
  }

  @Get('connections/:id/columns')
  async columns(@Param('id') id: string, @Query('database') database: string, @Query('schema') schema: string, @Query('table') table: string) {
    return { columns: await this.connections.driver(id).columns(database, schema, table) };
  }

  @Post('connections/:id/table')
  @HttpCode(200)
  table(@Param('id') id: string, @Body() dto: TableQueryDto) {
    return this.connections.driver(id).rows(dto.database, { schema: dto.schema, table: dto.table, limit: dto.limit ?? 50, offset: dto.offset ?? 0, orderBy: dto.orderBy, orderDir: dto.orderDir, filters: dto.filters ?? [] });
  }

  @Post('connections/:id/query')
  @HttpCode(200)
  async query(@Param('id') id: string, @Body() dto: SqlQueryDto) {
    const result = await this.connections.driver(id).run(dto.database, dto.sql, this.connections.find(id).readOnly);
    // Any statement may have changed the structure: the explorers refresh.
    if (!this.connections.find(id).readOnly && result.command !== 'SELECT') this.connections.changed(id, dto.database);
    return result;
  }

  // ---------------------------------------------------------------- rows

  @Post('connections/:id/rows')
  async insert(@Param('id') id: string, @Body() dto: RowDto) {
    const row = await this.connections.writable(id).insert(dto.database, dto.schema, dto.table, dto.values ?? {});
    this.connections.changed(id, dto.database);
    return { row };
  }

  @Put('connections/:id/rows')
  async updateRow(@Param('id') id: string, @Body() dto: RowDto) {
    const affected = await this.connections.writable(id).update(dto.database, dto.schema, dto.table, dto.key ?? {}, dto.values ?? {});
    this.connections.changed(id, dto.database);
    return { affected };
  }

  @Post('connections/:id/rows/delete')
  @HttpCode(200)
  async deleteRow(@Param('id') id: string, @Body() dto: RowDto) {
    const affected = await this.connections.writable(id).remove(dto.database, dto.schema, dto.table, dto.key ?? {});
    this.connections.changed(id, dto.database);
    return { affected };
  }

  // ---------------------------------------------------------------- liquibase

  /** Settings, applied changesets and lock (read from the database), pending ones from the last status, and the current run. */
  @Get('connections/:id/liquibase')
  async liquibaseState(@Param('id') id: string, @Query('database') database: string) {
    const db = database || this.connections.find(id).database;
    return {
      settings: this.liquibase.settings,
      ...(await this.liquibase.history(id, db)),
      pending: this.liquibase.pendingFor(id, db),
      run: this.liquibase.run() ?? null,
    };
  }

  @Post('connections/:id/liquibase/run')
  @HttpCode(202)
  async liquibaseRun(@Param('id') id: string, @Body() dto: LiquibaseRunDto) {
    const run = await this.liquibase.start(id, dto.database, dto.command);
    return { runId: run.id, commandLine: run.commandLine };
  }

  @Post('liquibase/cancel')
  @HttpCode(200)
  liquibaseCancel() {
    this.liquibase.cancel();
    return { ok: true };
  }

  // ---------------------------------------------------------------- structure

  @Post('connections/:id/databases')
  async createDatabase(@Param('id') id: string, @Body() dto: NameDto) {
    await this.connections.writable(id).createDatabase(checkName('Database', dto.name));
    this.connections.changed(id);
    return { ok: true };
  }

  @Delete('connections/:id/databases/:name')
  @HttpCode(204)
  async dropDatabase(@Param('id') id: string, @Param('name') name: string) {
    await this.connections.writable(id).dropDatabase(name);
    this.connections.changed(id);
  }

  @Post('connections/:id/schemas')
  async createSchema(@Param('id') id: string, @Body() dto: SchemaDto) {
    await this.connections.writable(id).createSchema(dto.database, checkName('Schema', dto.name));
    this.connections.changed(id, dto.database);
    return { ok: true };
  }

  @Post('connections/:id/schemas/delete')
  @HttpCode(200)
  async dropSchema(@Param('id') id: string, @Body() dto: SchemaDto) {
    await this.connections.writable(id).dropSchema(dto.database, dto.name);
    this.connections.changed(id, dto.database);
    return { ok: true };
  }

  @Post('connections/:id/tables')
  async createTable(@Param('id') id: string, @Body() dto: TableDto) {
    await this.connections.writable(id).createTable(dto.database, dto.schema, checkName('Table', dto.name), dto.columns);
    this.connections.changed(id, dto.database);
    return { ok: true };
  }

  @Post('connections/:id/tables/delete')
  @HttpCode(200)
  async dropTable(@Param('id') id: string, @Body() dto: TableRefDto) {
    await this.connections.writable(id).dropTable(dto.database, dto.schema, dto.table);
    this.connections.changed(id, dto.database);
    return { ok: true };
  }

  @Post('connections/:id/columns')
  async addColumn(@Param('id') id: string, @Body() dto: AddColumnDto) {
    await this.connections.writable(id).addColumn(dto.database, dto.schema, dto.table, dto.column);
    this.connections.changed(id, dto.database);
    return { ok: true };
  }

  @Post('connections/:id/columns/delete')
  @HttpCode(200)
  async dropColumn(@Param('id') id: string, @Body() dto: DropColumnDto) {
    await this.connections.writable(id).dropColumn(dto.database, dto.schema, dto.table, dto.column);
    this.connections.changed(id, dto.database);
    return { ok: true };
  }
}
