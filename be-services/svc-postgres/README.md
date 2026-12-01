# svc-postgres

PostgreSQL inspector built on `pg` (Pool). Runs alone on :4007 and is also mounted in api-gateway.

| Route | |
| --- | --- |
| `GET /api/postgres/status` | connected, server version, latency |
| `GET /api/postgres/schema` | user schemas → tables/views with estimated rows and size |
| `POST /api/postgres/table` | `{ schema, table, limit, offset, orderBy, orderDir, filters[] }`. Identifiers are checked against `pg_attribute` and quoted with `escapeIdentifier`; filter values are parameters. |
| `POST /api/postgres/query` | free SQL, run with `statement_timeout`, `BEGIN READ ONLY` when `readOnly`, and rows capped at `maxRows` |
| `POST /api/postgres/start` | starts `containerName` and waits until PostgreSQL accepts queries |
| `GET/POST/DELETE /api/postgres/config` | hot config: host, port, database, user, password, ssl, statementTimeoutMs, maxRows, readOnly, containerName. A change recreates the pool. |

Dates and times come back exactly as PostgreSQL prints them. `timestamp` without a time zone is not converted to UTC.
