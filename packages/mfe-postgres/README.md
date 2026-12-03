# @buswatch/mfe-postgres

Databases: PostgreSQL, SQL Server (also Azure SQL) and MySQL (also Azure Database for MySQL). Port 5187, route `/postgres`.

- **Connections**:
  - One per server, each with its engine and its own read-only switch. Three local ones come out of the box (`buswatch-postgres`, `buswatch-mssql`, `buswatch-mysql`); **+** adds others, including remote and Azure servers (TLS).
  - The status shows the version and latency. A connection that is down shows **Spin up**, which starts its container, or creates it from docker-compose the first time (MySQL).
  - The connections are mirrored to `buswatch.postgres.state` and travel with the workspace export and import.
- **Explorer**:
  - Database selector with **+ database** and drop.
  - Schemas with **+ schema**, and **+ table** / drop on hover. In MySQL a schema is the database itself.
  - Tables and views with estimated rows and size, and a filter.
- **Data**:
  - 50 rows per page, sort by clicking a column, and per-column filters (contains, case-insensitive).
  - **+ Row** opens the new-row form on the right; untouched columns take their default.
  - Selecting a row shows it, with JSON highlighted, and **Edit** / **Delete** act on it by primary key (tables without one are edited with SQL). Only the changed columns are written, and each field has an explicit NULL switch.
- **Structure**: columns with type, NULL, default, PK and auto-increment; **+ Column** and drop column.
- **New table**: designer with name and columns (type with suggestions for the engine, PK, auto-increment, NULL, default as SQL).
- **SQL**:
  - Ctrl/Cmd+Enter runs against the selected database. Read-only connections cannot write: `BEGIN READ ONLY` on PostgreSQL, a transaction that is always rolled back on SQL Server, and a read-only transaction plus a DDL block on MySQL.
  - The row cap is `maxRows`. Presets are saved in `buswatch.postgres.presets`.
- **Migrations (Liquibase)**, on the selected connection and database:
  - **Project** sets the changelog folder (use the same search path as your pipeline, because Liquibase stores the path in `databasechangelog.filename`), the master file, Docker or local CLI, image, contexts and schema.
  - The lock shows as Unlocked or Locked, with **Release lock** when locked.
  - **Check status** lists the pending changesets. **Run update**, **Validate** and **Rollback last (1)** ask for confirmation, and read-only connections cannot write.
  - The table mixes the pending changesets with the applied ones from `databasechangelog` (status, order, author, file, date, MD5, tag). The console shows the real output, live.
- Every destructive action asks for confirmation. Changes made in another tab refresh this one (`postgres:changed`).
- **Auto-refresh** every 5 s.
- Deep link: `/postgres?conn=<id>&db=<database>&schema=<schema>&table=<table>&mode=structure|sql|migrations`.
