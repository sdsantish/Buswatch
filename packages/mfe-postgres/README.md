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
- Every destructive action asks for confirmation. Changes made in another tab refresh this one (`postgres:changed`).
- **Auto-refresh** every 5 s.
- Deep link: `/postgres?conn=<id>&db=<database>&schema=<schema>&table=<table>&mode=structure|sql`.
