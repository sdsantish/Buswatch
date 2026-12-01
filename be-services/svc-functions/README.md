# svc-functions

Proxy to the admin API of local Azure Functions hosts. Calls leave the backend, so the browser never hits CORS and the master key never goes into a URL. Standalone on :4003 and mounted in api-gateway.

| Method | Route | Body |
| --- | --- | --- |
| POST | `/api/functions/host/status` | `{ host, port, masterKey? }` → state, version, latency, or Offline with a hint |
| POST | `/api/functions/host/functions` | same → normalised triggers |
| POST | `/api/functions/invoke/admin` | `+ { functionName, input? }` → `POST /admin/functions/{name}` |
| POST | `/api/functions/invoke/http` | `+ { method, path, headers?, body? }` |
| POST | `/api/functions/host/start-container` | `{ containerName }` (Docker) |
| GET, POST | `/api/functions/apps` | Local Function Apps by folder (registry saved in `.buswatch-data/functions-apps.config.json`) |
| POST | `/api/functions/apps/detect` | `{ path }` → runtime and name, without registering |
| PUT, DELETE | `/api/functions/apps/:id` | Name, port and extra env; delete also stops it |
| POST | `/api/functions/apps/:id/{start,stop,restart}` | `{ build? }`. Build: Maven `mavenBuildCommand` (default `mvn package azure-functions:package -DskipTests`, so the staging exists even when the pom doesn't bind the plugin) or npm. Then `func start --port`. State is pushed as `functions:app`, logs as `functions:log`. |
| GET | `/api/functions/apps/:id/logs` | Last `logLines` lines of the current run |
| GET/POST/DELETE | `/api/functions/config` | hot config: `requestTimeoutMs`, `statusPollMs`, `mavenBuildCommand`, `funcCommand`, `startTimeoutMs`, `logLines` |

The host list is client state (workspace), so these routes take the host in the body.

Local apps run only when the backend runs on the host: inside Docker it can't reach your projects, Maven or Core Tools, and the API says so. The processes are stopped when the backend stops.
