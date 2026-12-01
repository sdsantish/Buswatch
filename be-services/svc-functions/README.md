# svc-functions

Proxy to the admin API of local Azure Functions hosts. Calls leave the backend, so the browser never hits CORS and the master key never goes into a URL. Standalone on :4003 and mounted in api-gateway.

| Method | Route | Body |
| --- | --- | --- |
| POST | `/api/functions/host/status` | `{ host, port, masterKey? }` → state, version, latency, or Offline with a hint |
| POST | `/api/functions/host/functions` | same → normalised triggers |
| POST | `/api/functions/invoke/admin` | `+ { functionName, input? }` → `POST /admin/functions/{name}` |
| POST | `/api/functions/invoke/http` | `+ { method, path, headers?, body? }` |
| POST | `/api/functions/host/start-container` | `{ containerName }` (Docker) |
| GET/POST/DELETE | `/api/functions/config` | hot config: `requestTimeoutMs`, `statusPollMs` |

The host list is client state (workspace), so these routes take the host in the body.
