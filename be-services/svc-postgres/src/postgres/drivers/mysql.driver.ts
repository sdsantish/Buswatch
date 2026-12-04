import { BadRequestException } from '@nestjs/common';
import mysql from 'mysql2/promise';
import mysqlCore from 'mysql2';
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
} from './driver.js';

const q = (name: string) => `\`${name.replace(/`/g, '``')}\``;
const TYPE_NAMES = new Map<number, string>(Object.entries((mysqlCore as unknown as { Types: Record<string, number> }).Types).map(([name, id]) => [id, name.toLowerCase()]));
const SYSTEM = new Set(['information_schema', 'performance_schema', 'sys', 'mysql']);
/** Statements that end the transaction implicitly in MySQL, so a read-only transaction would not contain them. */
const IMPLICIT_COMMIT = /(^|;)\s*(CREATE|ALTER|DROP|TRUNCATE|RENAME|GRANT|REVOKE|LOCK|UNLOCK|LOAD|INSTALL|UNINSTALL)\b/i;

/** MySQL, and Azure Database for MySQL with the same driver. A schema is a database. */
export class MySqlDriver implements DbDriver {
  readonly engine = 'mysql' as const;
  readonly supportsSchemas = false;
  readonly types = ['int', 'bigint', 'varchar(255)', 'text', 'tinyint(1)', 'decimal(18,2)', 'datetime', 'timestamp', 'date', 'json', 'char(36)', 'blob', 'double'];
  private current?: mysql.Pool;

  constructor(
    private readonly settings: ConnectionSettings,
    private readonly options: DriverOptions,
  ) {}

  private get target() {
    return `MySQL ${this.settings.host}:${this.settings.port}`;
  }

  private get pool(): mysql.Pool {
    this.current ??= mysql.createPool({
      host: this.settings.host,
      port: this.settings.port,
      user: this.settings.user,
      password: this.settings.password,
      database: this.settings.database || undefined,
      ssl: this.settings.ssl ? { rejectUnauthorized: false } : undefined,
      connectionLimit: 4,
      connectTimeout: 5000,
      multipleStatements: true,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      decimalNumbers: false,
    });
    return this.current;
  }

  private async withConnection<T>(database: string | null, task: (connection: mysql.PoolConnection) => Promise<T>): Promise<T> {
    let connection: mysql.PoolConnection;
    try {
      connection = await this.pool.getConnection();
    } catch (error) {
      translate(error, this.target);
    }
    try {
      if (database) await connection.query(`USE ${q(database)}`);
      return await task(connection);
    } catch (error) {
      translate(error, this.target);
    } finally {
      connection.release();
    }
  }

  private query(connection: mysql.PoolConnection, text: string, values: unknown[] = []) {
    return connection.query({ sql: text, values, timeout: this.options.statementTimeoutMs });
  }

  private checkSchema(database: string, schema: string): void {
    if (schema !== database) throw new BadRequestException(`In MySQL the schema is the database (${database})`);
  }

  async version(): Promise<string> {
    return this.withConnection(null, async (connection) => {
      const [rows] = (await this.query(connection, 'SELECT VERSION() AS version')) as [Array<{ version: string }>, unknown];
      return rows[0].version;
    });
  }

  async databases(): Promise<string[]> {
    return this.withConnection(null, async (connection) => {
      const [rows] = (await this.query(connection, 'SHOW DATABASES')) as [Array<{ Database: string }>, unknown];
      return rows.map((row) => row.Database).filter((name) => !SYSTEM.has(name));
    });
  }

  async schemas(database: string): Promise<SchemaInfo[]> {
    return this.withConnection(null, async (connection) => {
      const [rows] = (await this.query(
        connection,
        'SELECT TABLE_NAME AS name, TABLE_TYPE AS type, TABLE_ROWS AS estimate, DATA_LENGTH + INDEX_LENGTH AS size FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
        [database],
      )) as [Array<{ name: string; type: string; estimate: string | null; size: string | null }>, unknown];
      const [objects] = (await this.query(
        connection,
        `SELECT LOWER(ROUTINE_TYPE) AS kind, ROUTINE_NAME AS name, NULL AS tbl,
                CASE WHEN ROUTINE_TYPE = 'FUNCTION' THEN CONCAT('→ ', DTD_IDENTIFIER) END AS detail
           FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?
         UNION ALL
         SELECT 'trigger', TRIGGER_NAME, EVENT_OBJECT_TABLE, CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION, ' · row')
           FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?
         UNION ALL
         SELECT 'index', INDEX_NAME, TABLE_NAME,
                CONCAT(CASE WHEN INDEX_NAME = 'PRIMARY' THEN 'primary key · ' WHEN MIN(NON_UNIQUE) = 0 THEN 'unique · ' ELSE '' END,
                       LOWER(MIN(INDEX_TYPE)), ' (', GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ', '), ')')
           FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?
          GROUP BY TABLE_NAME, INDEX_NAME
         ORDER BY 1, 2`,
        [database, database, database],
      )) as [Array<{ kind: SchemaObject['kind']; name: string; tbl: string | null; detail: string | null }>, unknown];
      return [
        {
          name: database,
          tables: rows.map((row) => ({ name: row.name, kind: row.type === 'VIEW' ? ('view' as const) : ('table' as const), estimatedRows: Number(row.estimate ?? 0), sizeBytes: row.type === 'VIEW' ? null : Number(row.size ?? 0) })),
          objects: objects.map((row) => ({ kind: row.kind, name: row.name, ...(row.tbl ? { table: row.tbl } : {}), ...(row.detail ? { detail: row.detail } : {}) })),
        },
      ];
    });
  }

  private async columnsWith(connection: mysql.PoolConnection, database: string, table: string): Promise<ColumnInfo[]> {
    const [rows] = (await this.query(
      connection,
      'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS def, COLUMN_KEY AS ckey, EXTRA AS extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
      [database, table],
    )) as [Array<{ name: string; type: string; nullable: string; def: string | null; ckey: string; extra: string }>, unknown];
    if (!rows.length) throw new Error(`${database}.${table} does not exist or has no columns`);
    return rows.map((row) => ({ name: row.name, type: row.type, nullable: row.nullable === 'YES', defaultValue: row.def, primaryKey: row.ckey === 'PRI', identity: /auto_increment/i.test(row.extra) }));
  }

  columns(database: string, schema: string, table: string): Promise<ColumnInfo[]> {
    this.checkSchema(database, schema);
    return this.withConnection(null, (connection) => this.columnsWith(connection, database, table));
  }

  private shape(result: unknown, fields: unknown, started: number, limit: number, notices: string[], command: string): QueryResult {
    // Several statements return one entry per statement: show the last one with rows.
    const results = Array.isArray(fields) && Array.isArray(fields[0]) ? (result as unknown[]) : [result];
    const fieldSets = Array.isArray(fields) && Array.isArray(fields[0]) ? (fields as unknown[]) : [fields];
    let index = results.length - 1;
    for (let item = results.length - 1; item >= 0; item -= 1) {
      if (Array.isArray(results[item]) && Array.isArray(fieldSets[item])) {
        index = item;
        break;
      }
    }
    const rows = Array.isArray(results[index]) ? (results[index] as Array<Record<string, unknown>>) : [];
    const header = Array.isArray(fieldSets[index]) ? (fieldSets[index] as Array<{ name: string; columnType?: number; type?: number }>) : [];
    const affected = !Array.isArray(results[index]) ? Number((results[index] as { affectedRows?: number })?.affectedRows ?? 0) : null;
    return {
      command,
      rowCount: header.length ? rows.length : affected,
      fields: header.map((field) => ({ name: field.name, dataType: TYPE_NAMES.get(field.columnType ?? field.type ?? -1) ?? 'unknown' })),
      rows: rows.slice(0, limit).map(plainRow),
      durationMs: elapsed(started),
      truncated: rows.length > limit,
      notices,
    };
  }

  rows(database: string, request: RowsRequest): Promise<RowsResult> {
    this.checkSchema(database, request.schema);
    return this.withConnection(null, async (connection) => {
      const columns = await this.columnsWith(connection, database, request.table);
      const filters = request.filters.filter((filter) => filter.value !== '');
      checkColumnsExist(columns, [...filters.map((filter) => filter.column), ...(request.orderBy ? [request.orderBy] : [])]);
      const relation = `${q(database)}.${q(request.table)}`;
      const where = filters.map((filter) => `CAST(${q(filter.column)} AS CHAR) LIKE ?`);
      const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      const orderSql = request.orderBy ? ` ORDER BY ${q(request.orderBy)} ${request.orderDir === 'desc' ? 'DESC' : 'ASC'}` : '';
      const text = `SELECT * FROM ${relation}${whereSql}${orderSql} LIMIT ${request.limit} OFFSET ${request.offset}`;
      const params = filters.map((filter) => likePattern(filter.value));
      const started = performance.now();
      const [rows, fields] = await this.query(connection, text, params);
      const shaped = this.shape(rows, fields, started, request.limit, [], 'SELECT');
      const [count] = (await this.query(connection, `SELECT COUNT(*) AS total FROM ${relation}${whereSql}`, params)) as [Array<{ total: string }>, unknown];
      return { ...shaped, sql: text, total: Number(count[0].total), columns, limit: request.limit, offset: request.offset };
    });
  }

  run(database: string, text: string, readOnly: boolean): Promise<QueryResult> {
    if (readOnly && IMPLICIT_COMMIT.test(text)) {
      throw new BadRequestException('The connection is read-only: DDL commits implicitly in MySQL and cannot run inside a read-only transaction');
    }
    return this.withConnection(database, async (connection) => {
      const command = /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() ?? '';
      if (readOnly) await connection.query('START TRANSACTION READ ONLY');
      const started = performance.now();
      try {
        const [rows, fields] = await this.query(connection, text);
        if (readOnly) await connection.query('ROLLBACK');
        const [warnings] = (await connection.query('SHOW WARNINGS')) as [Array<{ Level: string; Message: string }>, unknown];
        return this.shape(rows, fields, started, this.options.maxRows, warnings.map((item) => `${item.Level}: ${item.Message}`), command);
      } catch (error) {
        if (readOnly) await connection.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  async insert(database: string, schema: string, table: string, values: RowValues) {
    this.checkSchema(database, schema);
    return this.withConnection(null, async (connection) => {
      const columns = await this.columnsWith(connection, database, table);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      const relation = `${q(database)}.${q(table)}`;
      const [result] = (await this.query(
        connection,
        names.length ? `INSERT INTO ${relation} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})` : `INSERT INTO ${relation} () VALUES ()`,
        names.map((name) => values[name]),
      )) as [{ insertId: number }, unknown];
      // MySQL has no RETURNING: read the row back by its primary key (insertId for AUTO_INCREMENT).
      const primary = columns.filter((column) => column.primaryKey);
      if (!primary.length) return null;
      const key = primary.map((column) => (column.identity && !(column.name in values) ? String(result.insertId) : values[column.name]));
      const [rows] = (await this.query(connection, `SELECT * FROM ${relation} WHERE ${primary.map((column) => `${q(column.name)} = ?`).join(' AND ')}`, key)) as [Array<Record<string, unknown>>, unknown];
      return rows[0] ? plainRow(rows[0]) : null;
    });
  }

  async update(database: string, schema: string, table: string, key: RowValues, values: RowValues) {
    this.checkSchema(database, schema);
    return this.withConnection(null, async (connection) => {
      const columns = await this.columnsWith(connection, database, table);
      const primary = checkKey(columns, key, `${database}.${table}`);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      if (!names.length) return 0;
      const [result] = (await this.query(
        connection,
        `UPDATE ${q(database)}.${q(table)} SET ${names.map((name) => `${q(name)} = ?`).join(', ')} WHERE ${primary.map((name) => `${q(name)} = ?`).join(' AND ')}`,
        [...names.map((name) => values[name]), ...primary.map((name) => key[name])],
      )) as [{ affectedRows: number }, unknown];
      return result.affectedRows;
    });
  }

  async remove(database: string, schema: string, table: string, key: RowValues) {
    this.checkSchema(database, schema);
    return this.withConnection(null, async (connection) => {
      const columns = await this.columnsWith(connection, database, table);
      const primary = checkKey(columns, key, `${database}.${table}`);
      const [result] = (await this.query(connection, `DELETE FROM ${q(database)}.${q(table)} WHERE ${primary.map((name) => `${q(name)} = ?`).join(' AND ')}`, primary.map((name) => key[name]))) as [
        { affectedRows: number },
        unknown,
      ];
      return result.affectedRows;
    });
  }

  async createDatabase(name: string) {
    await this.withConnection(null, (connection) => this.query(connection, `CREATE DATABASE ${q(name)}`));
  }

  async dropDatabase(name: string) {
    await this.withConnection(null, (connection) => this.query(connection, `DROP DATABASE ${q(name)}`));
  }

  createSchema(): Promise<void> {
    throw new BadRequestException('MySQL has no schemas inside a database: create a database instead');
  }

  dropSchema(): Promise<void> {
    throw new BadRequestException('MySQL has no schemas inside a database: drop the database instead');
  }

  private columnSql(column: ColumnSpec): string {
    return [
      q(column.name),
      column.type.trim(),
      column.nullable && !column.primaryKey ? 'NULL' : 'NOT NULL',
      column.identity ? 'AUTO_INCREMENT' : '',
      column.defaultValue?.trim() && !column.identity ? `DEFAULT ${column.defaultValue.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  async createTable(database: string, schema: string, name: string, columns: ColumnSpec[]) {
    this.checkSchema(database, schema);
    checkColumns(columns);
    const primary = columns.filter((column) => column.primaryKey).map((column) => q(column.name));
    const body = [...columns.map((column) => this.columnSql(column)), ...(primary.length ? [`PRIMARY KEY (${primary.join(', ')})`] : [])];
    await this.withConnection(null, (connection) => this.query(connection, `CREATE TABLE ${q(database)}.${q(name)} (\n  ${body.join(',\n  ')}\n)`));
  }

  async dropTable(database: string, schema: string, table: string) {
    this.checkSchema(database, schema);
    await this.withConnection(null, async (connection) => {
      const [rows] = (await this.query(connection, 'SELECT TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [database, table])) as [Array<{ type: string }>, unknown];
      await this.query(connection, `DROP ${rows[0]?.type === 'VIEW' ? 'VIEW' : 'TABLE'} ${q(database)}.${q(table)}`);
    });
  }

  async addColumn(database: string, schema: string, table: string, column: ColumnSpec) {
    this.checkSchema(database, schema);
    checkColumns([column]);
    await this.withConnection(null, (connection) => this.query(connection, `ALTER TABLE ${q(database)}.${q(table)} ADD COLUMN ${this.columnSql({ ...column, primaryKey: false })}`));
  }

  async dropColumn(database: string, schema: string, table: string, column: string) {
    this.checkSchema(database, schema);
    await this.withConnection(null, async (connection) => {
      checkColumnsExist(await this.columnsWith(connection, database, table), [column]);
      await this.query(connection, `ALTER TABLE ${q(database)}.${q(table)} DROP COLUMN ${q(column)}`);
    });
  }

  async close() {
    const pool = this.current;
    this.current = undefined;
    await pool?.end().catch(() => undefined);
  }
}
