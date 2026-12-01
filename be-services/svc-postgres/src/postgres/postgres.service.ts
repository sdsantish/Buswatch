import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import pg from 'pg';
import { PostgresConfigService } from './postgres.config.js';
import type { SqlQueryDto, TableQueryDto } from './postgres.dto.js';

export interface FieldInfo {
  name: string;
  dataType: string;
}

export interface QueryResult {
  command: string;
  rowCount: number | null;
  fields: FieldInfo[];
  rows: Array<Record<string, unknown>>;
  durationMs: number;
  truncated: boolean;
  notices: string[];
}

export interface TableInfo {
  name: string;
  kind: 'table' | 'view' | 'materialized view' | 'partitioned table' | 'foreign table';
  estimatedRows: number;
  sizeBytes: number | null;
}

/** Conexiones a la base: el error se traduce a algo accionable cuando está apagada. */
function unavailable(error: unknown, host: string, port: number): never {
  const code = (error as { code?: string }).code;
  const message = (error as Error).message;
  if (code === 'ECONNREFUSED' || /ECONNREFUSED|timeout exceeded when trying to connect|Connection terminated/i.test(message)) {
    throw new ServiceUnavailableException(`PostgreSQL is not reachable at ${host}:${port} (${message})`);
  }
  throw error;
}

/** Valores que JSON no representa bien: bytea como \x…, bigints ya vienen como string. */
function plain(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return `\\x${value.toString('hex')}`;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  return value;
}

@Injectable()
export class PostgresService {
  private typeNames = new Map<number, string>();

  constructor(private readonly hot: PostgresConfigService) {}

  private async client(): Promise<pg.PoolClient> {
    try {
      return await this.hot.pool.connect();
    } catch (error) {
      unavailable(error, this.hot.config.host, this.hot.config.port);
    }
  }

  private async loadTypes(client: pg.PoolClient) {
    if (this.typeNames.size) return;
    const { rows } = await client.query<{ oid: number; typname: string }>('SELECT oid::int, typname FROM pg_type');
    this.typeNames = new Map(rows.map((row) => [row.oid, row.typname]));
  }

  private shape(result: pg.QueryResult, started: number, maxRows: number, notices: string[]): QueryResult {
    const rows = (result.rows ?? []) as Array<Record<string, unknown>>;
    const truncated = rows.length > maxRows;
    return {
      command: result.command ?? '',
      rowCount: result.rowCount,
      fields: (result.fields ?? []).map((field) => ({ name: field.name, dataType: this.typeNames.get(field.dataTypeID) ?? String(field.dataTypeID) })),
      rows: rows.slice(0, maxRows).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)]))),
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      truncated,
      notices,
    };
  }

  async status() {
    const { host, port, database, user, readOnly } = this.hot.config;
    const started = performance.now();
    try {
      const { rows } = await this.hot.pool.query<{ version: string; now: Date }>('SELECT current_setting(\'server_version\') AS version, now() AS now');
      return { connected: true, host, port, database, user, readOnly, serverVersion: rows[0].version, latencyMs: Math.round(performance.now() - started) };
    } catch (error) {
      return { connected: false, host, port, database, user, readOnly, latencyMs: Math.round(performance.now() - started), error: (error as Error).message };
    }
  }

  /** Esquemas de usuario con sus tablas, vistas y filas estimadas (pg_class.reltuples / n_live_tup). */
  async schema() {
    const client = await this.client();
    try {
      const { rows } = await client.query<{ schema: string; name: string; relkind: string; estimate: string; size: string | null }>(`
        SELECT n.nspname AS schema, c.relname AS name, c.relkind::text AS relkind,
               COALESCE(NULLIF(s.n_live_tup, 0), GREATEST(c.reltuples, 0))::bigint AS estimate,
               CASE WHEN c.relkind IN ('r','m','p') THEN pg_total_relation_size(c.oid) END AS size
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
        WHERE c.relkind IN ('r','v','m','p','f')
          AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
          AND n.nspname NOT LIKE 'pg_temp%' AND n.nspname NOT LIKE 'pg_toast_temp%'
          AND NOT c.relispartition
        ORDER BY n.nspname, c.relname`);
      const kinds: Record<string, TableInfo['kind']> = { r: 'table', v: 'view', m: 'materialized view', p: 'partitioned table', f: 'foreign table' };
      const schemas = new Map<string, TableInfo[]>();
      for (const row of rows) {
        const list = schemas.get(row.schema) ?? [];
        list.push({ name: row.name, kind: kinds[row.relkind] ?? 'table', estimatedRows: Number(row.estimate), sizeBytes: row.size === null ? null : Number(row.size) });
        schemas.set(row.schema, list);
      }
      return { schemas: [...schemas.entries()].map(([name, tables]) => ({ name, tables })) };
    } finally {
      client.release();
    }
  }

  /** Columnas reales de la relación: la única fuente de identificadores permitidos. */
  private async columns(client: pg.PoolClient, schema: string, table: string): Promise<Array<{ name: string; type: string }>> {
    const { rows } = await client.query<{ name: string; type: string }>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY a.attnum`,
      [schema, table],
    );
    if (!rows.length) throw new NotFoundException(`${schema}.${table} does not exist or has no columns`);
    return rows;
  }

  async table(dto: TableQueryDto) {
    const client = await this.client();
    try {
      await this.loadTypes(client);
      const columns = await this.columns(client, dto.schema, dto.table);
      const names = new Set(columns.map((column) => column.name));
      const relation = `${pg.escapeIdentifier(dto.schema)}.${pg.escapeIdentifier(dto.table)}`;
      const params: unknown[] = [];
      const where = (dto.filters ?? [])
        .filter((filter) => filter.value !== '')
        .map((filter) => {
          if (!names.has(filter.column)) throw new BadRequestException(`Unknown column ${filter.column}`);
          params.push(`%${filter.value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
          return `${pg.escapeIdentifier(filter.column)}::text ILIKE $${params.length}`;
        });
      if (dto.orderBy && !names.has(dto.orderBy)) throw new BadRequestException(`Unknown column ${dto.orderBy}`);
      const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      const orderSql = dto.orderBy ? ` ORDER BY ${pg.escapeIdentifier(dto.orderBy)} ${dto.orderDir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST` : '';
      const limit = dto.limit ?? 50;
      const offset = dto.offset ?? 0;
      const sql = `SELECT * FROM ${relation}${whereSql}${orderSql} LIMIT ${limit} OFFSET ${offset}`;
      const started = performance.now();
      const result = await client.query(sql, params);
      const shaped = this.shape(result, started, limit, []);
      const { rows: count } = await client.query<{ total: string }>(`SELECT count(*)::bigint AS total FROM ${relation}${whereSql}`, params);
      return { ...shaped, sql, total: Number(count[0].total), columns, limit, offset };
    } catch (error) {
      unavailable(error, this.hot.config.host, this.hot.config.port);
    } finally {
      client.release();
    }
  }

  /** SQL libre: statement_timeout del pool, transacción READ ONLY si readOnly, filas acotadas a maxRows. */
  async run(dto: SqlQueryDto): Promise<QueryResult> {
    const client = await this.client();
    const notices: string[] = [];
    const onNotice = (notice: { message?: string }) => notice.message && notices.push(notice.message);
    client.on('notice', onNotice);
    const { readOnly, maxRows } = this.hot.config;
    try {
      await this.loadTypes(client);
      await client.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
      const started = performance.now();
      const raw = (await client.query(dto.sql)) as pg.QueryResult | pg.QueryResult[];
      await client.query('COMMIT');
      // Varias sentencias devuelven un array: se muestra la última que devolvió filas (o la última).
      const results = Array.isArray(raw) ? raw : [raw];
      const result = [...results].reverse().find((item) => item.fields?.length) ?? results[results.length - 1];
      return this.shape(result, started, maxRows, notices);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      const pgError = error as { message: string; position?: string; code?: string; detail?: string; hint?: string };
      if (pgError.code === '25006') throw new BadRequestException(`${pgError.message}. The runner is read-only (Settings → readOnly).`);
      if (pgError.code) {
        throw new BadRequestException([pgError.message, pgError.detail, pgError.hint, pgError.position ? `at character ${pgError.position}` : null].filter(Boolean).join(' · '));
      }
      unavailable(error, this.hot.config.host, this.hot.config.port);
    } finally {
      client.off('notice', onNotice);
      client.release();
    }
  }
}
