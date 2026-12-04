import pg from 'pg';
import {
  checkColumns,
  checkColumnsExist,
  checkKey,
  elapsed,
  likePattern,
  plainRow,
  translate,
  type ColumnInfo,
  type ColumnSpec,
  type ConnectionSettings,
  type DbDriver,
  type DriverOptions,
  type QueryResult,
  type RowValues,
  type RowsRequest,
  type RowsResult,
  type SchemaInfo,
  type SchemaObject,
  type TableInfo,
} from './driver.js';

/** date, time, timetz, timestamp, timestamptz and interval (and their arrays) come back as text, as Postgres prints them. */
const RAW_TEXT_TYPES = new Set([1082, 1083, 1266, 1114, 1184, 1186, 1182, 1183, 1270, 1115, 1185, 1187]);
const q = (name: string) => pg.escapeIdentifier(name);

export class PostgresDriver implements DbDriver {
  readonly engine = 'postgres' as const;
  readonly supportsSchemas = true;
  readonly types = ['integer', 'bigint', 'text', 'varchar(255)', 'boolean', 'numeric(18,2)', 'timestamptz', 'timestamp', 'date', 'uuid', 'jsonb', 'bytea', 'smallint', 'double precision', 'text[]'];
  private readonly pools = new Map<string, pg.Pool>();
  private typeNames = new Map<number, string>();

  constructor(
    private readonly settings: ConnectionSettings,
    private readonly options: DriverOptions,
  ) {}

  private get target() {
    return `PostgreSQL ${this.settings.host}:${this.settings.port}`;
  }

  private pool(database = this.settings.database): pg.Pool {
    let pool = this.pools.get(database);
    if (!pool) {
      pool = new pg.Pool({
        host: this.settings.host,
        port: this.settings.port,
        database,
        user: this.settings.user,
        password: this.settings.password,
        ssl: this.settings.ssl ? { rejectUnauthorized: false } : undefined,
        max: 4,
        connectionTimeoutMillis: 3000,
        idleTimeoutMillis: 30_000,
        statement_timeout: this.options.statementTimeoutMs,
        application_name: 'buswatch',
        types: { getTypeParser: ((oid: number, format?: 'text' | 'binary') => (RAW_TEXT_TYPES.has(oid) ? (value: string) => value : pg.types.getTypeParser(oid, format))) as typeof pg.types.getTypeParser },
      });
      // An idle client failing (the database went down) must not crash the process.
      pool.on('error', () => undefined);
      this.pools.set(database, pool);
    }
    return pool;
  }

  private async withClient<T>(database: string, task: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    let client: pg.PoolClient;
    try {
      client = await this.pool(database).connect();
    } catch (error) {
      translate(error, this.target);
    }
    try {
      if (!this.typeNames.size) {
        const { rows } = await client.query<{ oid: number; typname: string }>('SELECT oid::int, typname FROM pg_type');
        this.typeNames = new Map(rows.map((row) => [row.oid, row.typname]));
      }
      return await task(client);
    } catch (error) {
      const failure = error as { code?: string; message: string; detail?: string; hint?: string; position?: string };
      if (failure.code === '25006') translate(new Error(`${failure.message}. The connection is read-only.`), this.target);
      if (failure.code && failure.code.length === 5) translate(new Error([failure.message, failure.detail, failure.hint, failure.position ? `at character ${failure.position}` : null].filter(Boolean).join(' · ')), this.target);
      translate(error, this.target);
    } finally {
      client.release();
    }
  }

  private shape(result: pg.QueryResult, started: number, limit: number, notices: string[]): QueryResult {
    const rows = (result.rows ?? []) as Array<Record<string, unknown>>;
    return {
      command: result.command ?? '',
      rowCount: result.rowCount,
      fields: (result.fields ?? []).map((field) => ({ name: field.name, dataType: this.typeNames.get(field.dataTypeID) ?? String(field.dataTypeID) })),
      rows: rows.slice(0, limit).map(plainRow),
      durationMs: elapsed(started),
      truncated: rows.length > limit,
      notices,
    };
  }

  async version(): Promise<string> {
    return this.withClient(this.settings.database, async (client) => (await client.query<{ version: string }>("SELECT current_setting('server_version') AS version")).rows[0].version);
  }

  async databases(): Promise<string[]> {
    return this.withClient(this.settings.database, async (client) => (await client.query<{ name: string }>('SELECT datname AS name FROM pg_database WHERE NOT datistemplate ORDER BY datname')).rows.map((row) => row.name));
  }

  async schemas(database: string): Promise<SchemaInfo[]> {
    return this.withClient(database, async (client) => {
      const { rows } = await client.query<{ schema: string; name: string | null; relkind: string | null; estimate: string | null; size: string | null }>(`
        SELECT n.nspname AS schema, c.relname AS name, c.relkind::text AS relkind,
               COALESCE(NULLIF(s.n_live_tup, 0), GREATEST(c.reltuples, 0))::bigint AS estimate,
               CASE WHEN c.relkind IN ('r','m','p') THEN pg_total_relation_size(c.oid) END AS size
        FROM pg_namespace n
        LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind IN ('r','v','m','p','f') AND NOT c.relispartition
        LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
        WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
          AND n.nspname NOT LIKE 'pg_temp%' AND n.nspname NOT LIKE 'pg_toast_temp%'
        ORDER BY n.nspname, c.relname`);
      const kinds: Record<string, TableInfo['kind']> = { r: 'table', v: 'view', m: 'materialized view', p: 'partitioned table', f: 'foreign table' };
      const schemas = new Map<string, SchemaInfo>();
      for (const row of rows) {
        const schema = schemas.get(row.schema) ?? { name: row.schema, tables: [], objects: [] };
        if (row.name) schema.tables.push({ name: row.name, kind: kinds[row.relkind ?? 'r'] ?? 'table', estimatedRows: Number(row.estimate ?? 0), sizeBytes: row.size === null ? null : Number(row.size) });
        schemas.set(row.schema, schema);
      }
      for (const object of await this.objectsWith(client)) schemas.get(object.schema)?.objects.push(object.item);
      return [...schemas.values()];
    });
  }

  /** Functions, procedures, triggers, indexes and sequences, without the ones extensions own. */
  private async objectsWith(client: pg.PoolClient): Promise<Array<{ schema: string; item: SchemaObject }>> {
    const { rows } = await client.query<{ schema: string; kind: SchemaObject['kind']; name: string; tbl: string | null; detail: string | null }>(`
      WITH user_ns AS (
        SELECT oid, nspname FROM pg_namespace
        WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast')
          AND nspname NOT LIKE 'pg_temp%' AND nspname NOT LIKE 'pg_toast_temp%'
      ), ext AS (
        SELECT objid FROM pg_depend WHERE deptype = 'e'
      )
      SELECT n.nspname AS schema, CASE p.prokind WHEN 'p' THEN 'procedure' ELSE 'function' END AS kind, p.proname AS name, NULL AS tbl,
             '(' || pg_get_function_identity_arguments(p.oid) || ')' ||
             CASE WHEN p.prokind = 'p' THEN '' ELSE ' → ' || format_type(p.prorettype, NULL) END AS detail
        FROM pg_proc p JOIN user_ns n ON n.oid = p.pronamespace
       WHERE p.prokind IN ('f','p') AND p.oid NOT IN (SELECT objid FROM ext)
      UNION ALL
      SELECT n.nspname, 'trigger', t.tgname, c.relname,
             CASE WHEN t.tgtype & 64 <> 0 THEN 'INSTEAD OF' WHEN t.tgtype & 2 <> 0 THEN 'BEFORE' ELSE 'AFTER' END || ' ' ||
             concat_ws(' OR ',
               CASE WHEN t.tgtype & 4 <> 0 THEN 'INSERT' END,
               CASE WHEN t.tgtype & 16 <> 0 THEN 'UPDATE' END,
               CASE WHEN t.tgtype & 8 <> 0 THEN 'DELETE' END,
               CASE WHEN t.tgtype & 32 <> 0 THEN 'TRUNCATE' END) ||
             CASE WHEN t.tgtype & 1 <> 0 THEN ' · row' ELSE ' · statement' END ||
             CASE WHEN t.tgenabled = 'D' THEN ' · disabled' ELSE '' END
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN user_ns n ON n.oid = c.relnamespace
       WHERE NOT t.tgisinternal
      UNION ALL
      SELECT n.nspname, 'index', ic.relname, c.relname,
             CASE WHEN i.indisprimary THEN 'primary key · ' WHEN i.indisunique THEN 'unique · ' ELSE '' END ||
             regexp_replace(pg_get_indexdef(i.indexrelid), '^.* USING ', '')
        FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_class c ON c.oid = i.indrelid JOIN user_ns n ON n.oid = c.relnamespace
       WHERE ic.oid NOT IN (SELECT objid FROM ext)
      UNION ALL
      SELECT n.nspname, 'sequence', c.relname, NULL, format_type(s.seqtypid, NULL)
        FROM pg_class c JOIN pg_sequence s ON s.seqrelid = c.oid JOIN user_ns n ON n.oid = c.relnamespace
       WHERE c.relkind = 'S' AND c.oid NOT IN (SELECT objid FROM ext)
      ORDER BY 1, 2, 3`);
    return rows.map((row) => ({ schema: row.schema, item: { kind: row.kind, name: row.name, ...(row.tbl ? { table: row.tbl } : {}), ...(row.detail ? { detail: row.detail } : {}) } }));
  }

  private async columnsWith(client: pg.PoolClient, schema: string, table: string): Promise<ColumnInfo[]> {
    const { rows } = await client.query<{ name: string; type: string; notnull: boolean; def: string | null; pk: boolean; identity: string }>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull,
              pg_get_expr(d.adbin, d.adrelid) AS def,
              EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY (i.indkey)) AS pk,
              a.attidentity::text AS identity
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
       WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY a.attnum`,
      [schema, table],
    );
    if (!rows.length) throw new Error(`${schema}.${table} does not exist or has no columns`);
    return rows.map((row) => ({
      name: row.name,
      type: row.type,
      nullable: !row.notnull,
      defaultValue: row.def,
      primaryKey: row.pk,
      identity: row.identity === 'a' || row.identity === 'd' || /^nextval\(/.test(row.def ?? ''),
    }));
  }

  columns(database: string, schema: string, table: string): Promise<ColumnInfo[]> {
    return this.withClient(database, (client) => this.columnsWith(client, schema, table));
  }

  rows(database: string, request: RowsRequest): Promise<RowsResult> {
    return this.withClient(database, async (client) => {
      const columns = await this.columnsWith(client, request.schema, request.table);
      const filters = request.filters.filter((filter) => filter.value !== '');
      checkColumnsExist(columns, [...filters.map((filter) => filter.column), ...(request.orderBy ? [request.orderBy] : [])]);
      const relation = `${q(request.schema)}.${q(request.table)}`;
      const params: unknown[] = [];
      const where = filters.map((filter) => {
        params.push(likePattern(filter.value));
        return `${q(filter.column)}::text ILIKE $${params.length}`;
      });
      const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      const orderSql = request.orderBy ? ` ORDER BY ${q(request.orderBy)} ${request.orderDir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST` : '';
      const sql = `SELECT * FROM ${relation}${whereSql}${orderSql} LIMIT ${request.limit} OFFSET ${request.offset}`;
      const started = performance.now();
      const result = await client.query(sql, params);
      const shaped = this.shape(result, started, request.limit, []);
      const { rows: count } = await client.query<{ total: string }>(`SELECT count(*)::bigint AS total FROM ${relation}${whereSql}`, params);
      return { ...shaped, sql, total: Number(count[0].total), columns, limit: request.limit, offset: request.offset };
    });
  }

  run(database: string, sql: string, readOnly: boolean): Promise<QueryResult> {
    return this.withClient(database, async (client) => {
      const notices: string[] = [];
      const onNotice = (notice: { message?: string }) => notice.message && notices.push(notice.message);
      client.on('notice', onNotice);
      try {
        // A transaction keeps several statements atomic; CREATE/DROP DATABASE need autocommit and run without one.
        const autocommit = !readOnly && /^\s*(CREATE|DROP|ALTER)\s+DATABASE\b|^\s*VACUUM\b/i.test(sql);
        if (!autocommit) await client.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
        const started = performance.now();
        try {
          const raw = (await client.query(sql)) as pg.QueryResult | pg.QueryResult[];
          if (!autocommit) await client.query('COMMIT');
          // Several statements: show the last one that returned rows (or the last one).
          const results = Array.isArray(raw) ? raw : [raw];
          const result = [...results].reverse().find((item) => item.fields?.length) ?? results[results.length - 1];
          return this.shape(result, started, this.options.maxRows, notices);
        } catch (error) {
          if (!autocommit) await client.query('ROLLBACK').catch(() => undefined);
          throw error;
        }
      } finally {
        client.off('notice', onNotice);
      }
    });
  }

  async insert(database: string, schema: string, table: string, values: RowValues) {
    return this.withClient(database, async (client) => {
      const columns = await this.columnsWith(client, schema, table);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      const relation = `${q(schema)}.${q(table)}`;
      const sql = names.length
        ? `INSERT INTO ${relation} (${names.map(q).join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`
        : `INSERT INTO ${relation} DEFAULT VALUES RETURNING *`;
      const result = await client.query(sql, names.map((name) => values[name]));
      return result.rows[0] ? plainRow(result.rows[0] as Record<string, unknown>) : null;
    });
  }

  async update(database: string, schema: string, table: string, key: RowValues, values: RowValues) {
    return this.withClient(database, async (client) => {
      const columns = await this.columnsWith(client, schema, table);
      const primary = checkKey(columns, key, `${schema}.${table}`);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      if (!names.length) return 0;
      const params = [...names.map((name) => values[name]), ...primary.map((name) => key[name])];
      const sql = `UPDATE ${q(schema)}.${q(table)} SET ${names.map((name, index) => `${q(name)} = $${index + 1}`).join(', ')} WHERE ${primary.map((name, index) => `${q(name)} = $${names.length + index + 1}`).join(' AND ')}`;
      return (await client.query(sql, params)).rowCount ?? 0;
    });
  }

  async remove(database: string, schema: string, table: string, key: RowValues) {
    return this.withClient(database, async (client) => {
      const columns = await this.columnsWith(client, schema, table);
      const primary = checkKey(columns, key, `${schema}.${table}`);
      const sql = `DELETE FROM ${q(schema)}.${q(table)} WHERE ${primary.map((name, index) => `${q(name)} = $${index + 1}`).join(' AND ')}`;
      return (await client.query(sql, primary.map((name) => key[name]))).rowCount ?? 0;
    });
  }

  async createDatabase(name: string) {
    await this.withClient(this.settings.database, (client) => client.query(`CREATE DATABASE ${q(name)}`));
  }

  async dropDatabase(name: string) {
    await this.pools.get(name)?.end().catch(() => undefined);
    this.pools.delete(name);
    // WITH (FORCE) closes the other sessions (PostgreSQL 13+), as dropping from the portal expects.
    await this.withClient(this.settings.database === name ? 'postgres' : this.settings.database, (client) => client.query(`DROP DATABASE ${q(name)} WITH (FORCE)`));
  }

  async createSchema(database: string, name: string) {
    await this.withClient(database, (client) => client.query(`CREATE SCHEMA ${q(name)}`));
  }

  async dropSchema(database: string, name: string) {
    await this.withClient(database, (client) => client.query(`DROP SCHEMA ${q(name)} CASCADE`));
  }

  private columnSql(column: ColumnSpec): string {
    return [
      q(column.name),
      column.type.trim(),
      column.identity ? 'GENERATED BY DEFAULT AS IDENTITY' : '',
      column.nullable && !column.primaryKey ? '' : 'NOT NULL',
      column.defaultValue?.trim() && !column.identity ? `DEFAULT ${column.defaultValue.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  async createTable(database: string, schema: string, name: string, columns: ColumnSpec[]) {
    checkColumns(columns);
    const primary = columns.filter((column) => column.primaryKey).map((column) => q(column.name));
    const body = [...columns.map((column) => this.columnSql(column)), ...(primary.length ? [`PRIMARY KEY (${primary.join(', ')})`] : [])];
    await this.withClient(database, (client) => client.query(`CREATE TABLE ${q(schema)}.${q(name)} (\n  ${body.join(',\n  ')}\n)`));
  }

  async dropTable(database: string, schema: string, table: string) {
    await this.withClient(database, async (client) => {
      const { rows } = await client.query<{ relkind: string }>('SELECT c.relkind::text AS relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2', [schema, table]);
      const kind = rows[0]?.relkind === 'v' ? 'VIEW' : rows[0]?.relkind === 'm' ? 'MATERIALIZED VIEW' : 'TABLE';
      await client.query(`DROP ${kind} ${q(schema)}.${q(table)}`);
    });
  }

  async addColumn(database: string, schema: string, table: string, column: ColumnSpec) {
    checkColumns([column]);
    await this.withClient(database, (client) => client.query(`ALTER TABLE ${q(schema)}.${q(table)} ADD COLUMN ${this.columnSql({ ...column, primaryKey: false })}`));
  }

  async dropColumn(database: string, schema: string, table: string, column: string) {
    await this.withClient(database, async (client) => {
      checkColumnsExist(await this.columnsWith(client, schema, table), [column]);
      await client.query(`ALTER TABLE ${q(schema)}.${q(table)} DROP COLUMN ${q(column)}`);
    });
  }

  async close() {
    await Promise.all([...this.pools.values()].map((pool) => pool.end().catch(() => undefined)));
    this.pools.clear();
  }
}
