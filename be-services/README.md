# be-services · Buswatch backend

NestJS 12 monorepo (ESM, `nest-cli.json` in monorepo mode, `tsc` builder). In development one **api-gateway** process mounts every domain and the WebSocket Hub. In production each `svc-*` can be built and deployed on its own.

| Project | Port | Routes | Contents |
|---|---|---|---|
| `api-gateway` | 4000 | everything below + `GET /api/gateway` | All domain modules in one process, single Socket.IO Hub |
| `svc-service-bus` | 4001 | `/api/service-bus/*` | Service Bus emulator: topology, counts, peek / receive & delete / send / purge / delete, AMQP link pool, live tail (`sb:watch`), emulator status push (`sb:status`), `ensure-up` |
| `svc-storage` | 4002 | `/api/storage/*` | Azurite Blob: containers with access level, virtual hierarchy listing, streaming upload, metadata, bulk delete, SAS URLs, change push (`storage:changed`), `ensure-up` + CORS |
| `svc-functions` | 4003 | `/api/functions/*` | Local Function hosts: status, triggers, admin invoke, HTTP runner, container start |
| `svc-telemetry` | 4004 | `/v2/track`, `/ai/v2/track` (+ `v2.1`), `/v1/traces`, `/v1/logs`, `/api/telemetry/*` | Application Insights receiver (JSON, NDJSON, gzip) and OTLP/HTTP receiver (protobuf or JSON; spans and logs mapped to AI items), circular buffer, `telemetry:items` |
| `svc-gateway` | 4005 | `/entra/{tenant}/*`, `/apim/{prefix}/*`, `/api/gateway/*` | Local Entra ID (discovery, JWKS, client_credentials, RS256) and APIM proxy with policies |
| `svc-vault` | 4006 | `/kv/secrets/*`, `/appconfig/kv/*`, `/api/vault/*` | Secrets and flags by label, Key Vault and App Configuration emulation, .env / local.settings.json / YAML exports |
| `svc-postgres` | 4007 | `/api/postgres/*` | node-postgres pool: schema, paginated tables with filters, read-only SQL runner, container start |
| `svc-sandbox` | 4008 | `/mock/{namespace}/*`, `/api/sandbox/*` | External API mocks with scenarios, latency, connection drops and callbacks; HTTP client with environments (`POST /api/sandbox/send`) |
| `svc-infra` | 4009 | `/api/infra/*` | Docker daemon, containers by Compose stack, stats, logs, inspect, actions, `ensure-service`, `compose-up` |
| `shared-backend` | — | — | Library: `SharedBackendModule`, `HotConfigService`, `DockerOrchestratorService`, WebSocket Hub, `bootstrapService` |

Each domain module exports from `<svc>/src/index.ts` and is imported by alias (`@buswatch/svc-service-bus`). The Nest CLI rewrites those aliases to relative ESM paths at build time.

## Commands

```powershell
pnpm --filter @buswatch/be-services dev            # api-gateway in watch mode (:4000)
pnpm --filter @buswatch/be-services dev:<id>          # one service alone (dev:service-bus … dev:telemetry)
pnpm --filter @buswatch/be-services build          # every app, each into dist/<app>
pnpm --filter @buswatch/be-services exec nest build svc-storage
pnpm --filter @buswatch/be-services test
docker build -f docker/Dockerfile.backend -t buswatch-backend .   # from azure-local/; BUSWATCH_APP picks the app at run time
```

`PORT` overrides the listening port. `bootstrapService(module, { rawBodyRoutes })` gives the listed routes the raw body as a Buffer (telemetry ingestion, `/apim`, `/mock`): Nest's JSON parser would reject gzip NDJSON labelled `application/json` and would re-encode proxied bodies. CORS allows the shell (5173), the remotes (5181–5189) and nginx (8080). `BUSWATCH_CORS_ORIGINS` adds more origins.

## Hot configuration (`HotConfigService<T>`)

No service needs a rebuild or restart to change a connection string, path or timeout.

- **Defaults**: come from environment variables.
- **Saved values**: `.buswatch-data/<module>.config.json` (`BUSWATCH_DATA_DIR`) overrides the defaults. It is written atomically (temp file + rename).
- **Endpoints**: `GET /api/<module>/config` (current, source, file, defaults), `POST /api/<module>/config` (partial changes) and `DELETE` (back to defaults). A `class-validator` DTO validates the payload and rejects unknown keys.
- **Reload**: after validating and writing, `onConfigReload(next, previous)` rebuilds the clients without restarting:
  - Service Bus: a new `ServiceBusClient`; the old one closes after 10 s so in-flight operations finish.
  - Storage: a new `BlobServiceClient`.
  - Infra: reconfigures the Docker connection.
- **Rollback**: if the reload throws, the file, the state and the clients return to the previous configuration, and the call answers `400`.
- **Notification**: every reload is announced on the module's room as `config:reloaded`.

To add a module: extend `HotConfigService<T>`, implement `defaults()`, `onConfigReload()` and `dispose()`, and register `createConfigController('api/<module>', YourConfigService)` in the module's controllers.

## Docker orchestration (`DockerOrchestratorService`)

- **Connection**: `infra.dockerHost` or `DOCKER_HOST`. If neither is set, it uses `//./pipe/docker_engine` on Windows and `/var/run/docker.sock` on Linux/Mac. `GET /api/infra/docker` shows whether the daemon answers and through which transport.
- **CLI fallback**: when the API can't be reached (for example Docker Engine inside WSL without an exposed socket), `containerAction` and the svc-infra monitor use the docker CLI instead (`docker`, or `wsl -- docker` on Windows; the same choice as compose). `runDockerCli(args)` is public for that.
- **`ensureStack({ name, containers, compose, ready, progressRoom })`**: the full sequence any module reuses:
  1. If the HTTP readiness probe already answers, nothing to do.
  2. With the Docker API: start the existing containers and create the creatable ones.
  3. Otherwise: `composeUp`.
  4. Wait until the probe answers.

  Progress goes to `infra` and also to `progressRoom`.
- **`ensureContainerRunning({ containerName, image, ports, env, cmd, binds })`**:
  - Finds the container by name, or else by image.
  - Starts or unpauses it if stopped. If it doesn't exist, pulls the image (progress as `infra:pull`), then creates and starts it.
  - Waits for the TCP ports to open.
- **`composeUp(file, service?)`**: runs `docker compose -f … up -d`. Output streams line by line as `infra:compose`. On Windows without a `docker` CLI it goes through `wsl [-d distro] -- docker compose` and converts the path to `/mnt/c/…`. `infra.composeCommand` forces one or the other.
- **`containerAction(id, start | stop | restart)`**: used by Functions, PostgreSQL and the Infrastructure module. Emits `infra:container`.
- **`POST /api/infra/ensure-service`** takes `{ "service": "service-bus" | "storage" }` (a preset) or `{ "container": {…} }` (any container). Presets work in this order:
  1. HTTP readiness check. If the service already answers, it is done.
  2. If the Docker API answers, start the existing containers or create the ones that can be created.
  3. Otherwise, `docker compose up` with `infra.composeFiles[service]`.
  4. Wait for HTTP readiness again.

  TCP alone isn't enough: on WSL2 the localhost relay keeps accepting connections when the container is stopped, and `docker-proxy` accepts before the service is ready.

## svc-service-bus in detail

| Method | Path | Purpose |
|---|---|---|
| GET | `entities`, `stats` | Topology from the emulator `config.json`, and peek-based counts (active + DLQ) |
| GET | `health` | Check now (also publishes `sb:status` if it changed) |
| GET | `pool` | Cached AMQP links |
| POST | `messages/peek` | Newest messages + total. Doesn't consume. |
| POST | `messages/receive` | **Receive & Delete**: consumes the oldest N |
| POST | `messages/send`, `messages/purge`, `messages/delete` | Send, empty a subqueue, complete one message by sequence number |
| POST | `ensure-up` | **Spin Up Emulator** (see below) |
| GET | `topology` | Where the topology comes from: `emulator` (management API) or `config` (its config.json, when the API doesn't answer) |
| POST, DELETE | `queues`, `queues/:name`, `topics`, `topics/:name`, `topics/:topic/subscriptions[/:name]` | Create or delete entities live through the emulator management API (port 5300), also written to config.json so they survive emulator restarts. Emits `sb:topology`. |
| GET, POST, DELETE | `config` | Hot config: see the fields below |

Config fields: `connectionString`, `managementConnectionString` (port 5300), `configPath`, `healthUrl`, `livePollMs`, `countCap`, `sessionTimeoutMs`, `composeFile`, `composeService`.

- **AMQP pool** (`ServiceBusLinkPool`):
  - Keeps one `ServiceBusSender` per entity and one peek `ServiceBusReceiver` per target and subqueue, reused across requests and live-tail ticks. Peek receivers are safe to share because every peek passes an explicit `fromSequenceNumber`.
  - A link that fails is evicted and recreated.
  - A new connection string swaps the whole pool; the old one closes after 10 s.
- **Live tail**:
  - `sb:watch` peeks every `livePollMs`.
  - `sb:messages` is pushed only when the content changed. It includes the `newSequenceNumbers` the server detected since the previous push.
  - Otherwise a light `sb:tick` is pushed.
- **Status push**:
  - `ServiceBusStatusService` checks `healthUrl` every 5 s and pushes `sb:status` to room `sb` on every change.
  - When the emulator comes back it recreates the AMQP pool, because the old links died with the emulator.
- **`ensure-up`**: `DockerOrchestratorService.ensureStack` with the `buswatch-mssql` and `buswatch-servicebus` containers (or any container running the same images).
  - It uses the Docker API when it is reachable. Otherwise, or if the containers don't exist, it runs `composeFile` / `composeService`.
  - It waits for `healthUrl` and reconnects the pool.
  - Progress goes to room `sb` (`infra:compose`, `infra:service`, `infra:ensure`).

## svc-storage in detail

Paths are under `/api/storage`. Blob names go in `?name=` because they may contain `/`.

| Method | Path | Purpose |
|---|---|---|
| GET | `status` | Is the Blob endpoint reachable? |
| POST | `ensure-up` | **Spin Up Azurite**, then apply CORS |
| GET, POST | `cors` | Read or re-apply the Blob service CORS rules (Buswatch origins) |
| GET, POST | `containers` | List (blob count, public access) or create (`publicAccess: private \| blob`) |
| GET, DELETE | `containers/:c` | Properties (access, URL, etag) or delete |
| GET | `containers/:c/list?prefix=&cursor=&pageSize=` | One level of the virtual hierarchy (`listBlobsByHierarchy('/')` + `byPage`) |
| POST | `containers/:c/blobs?prefix=&name=` | Multipart upload streamed to Azurite. `prefix` sets the target folder, `name` replaces that blob. |
| POST | `containers/:c/blob/text` | Create a blob from text |
| POST | `containers/:c/blobs/delete` | Bulk delete, with a result per blob |
| GET, DELETE | `containers/:c/blob?name=` | Content (stream; `&download=1` for attachment) or delete |
| GET | `containers/:c/blob/properties?name=` | ETag, type, length, MD5, tier, dates, URL, metadata |
| PUT | `containers/:c/blob/metadata?name=` | Replace the metadata (`setMetadata`). Keys must be valid identifiers. |
| GET | `containers/:c/blob/bytes?name=&count=` | First bytes (range read) for binary previews |
| GET | `containers/:c/blob/url?name=` | Read-only SAS URL (1 h) on the public endpoint |
| GET, POST, DELETE | `config` | Hot config: `connectionString`, `publicBlobEndpoint`, `containerName`, `image`, `composeFile`, `composeService` |

- **Uploads**: busboy pipes each multipart file into `blockBlobClient.uploadStream`, in 4 MB blocks with 4 in flight. Files up to 1 GB never sit fully in RAM: a 200 MB upload grows the process by about 75 MB. Downloads stream `readableStreamBody`.
- **Push**: every mutation emits `storage:changed` `{ container, action, names }` to room `storage`.
- **`ensure-up`**: `ensureStack` with `containerName` (default `buswatch-azurite`).
  - If no container has that name, it reuses one running the same image (e.g. an existing `azurite`), or creates it with the `buswatch_azurite-data` volume (the same one docker compose uses).
  - Without the Docker API it falls back to `composeFile`.
  - Once the Blob endpoint answers, it sets CORS for the Buswatch origins, so browsers can use SAS URLs directly.

## WebSocket Hub

One Socket.IO server per process, with rooms `sb`, `storage`, `functions`, `telemetry`, `gateway`, `vault`, `postgres`, `sandbox` and `infra`.

- **Client → server**: `room:join` / `room:leave` (acked; unknown rooms are rejected).
- **Server → client**:

  | Event | Content |
  |---|---|
  | `config:reloaded` | A module applied a new configuration |
  | `infra:ensure`, `infra:service`, `infra:pull`, `infra:compose` | Progress of starting infrastructure |
  | `sb:messages`, `sb:tick`, `sb:stream-error` | Live tail of a socket's `sb:watch` / `sb:unwatch` |
  | `sb:status` | The Service Bus emulator went up or down |
  | `sb:topology` | A queue, topic or subscription was created or deleted |
  | `storage:changed` | Blobs or containers changed in Azurite |
  | `infra:container` | A container was started, stopped or restarted |
  | `telemetry:items`, `telemetry:cleared` | Telemetry received / buffer cleared |
  | `gateway:traffic`, `gateway:token`, `gateway:cleared`, `gateway:state` | APIM exchange, token issued, logs cleared, apps/APIs/keys changed |
  | `vault:changed` | Secrets, flags or labels changed |
  | `sandbox:traffic`, `sandbox:cleared`, `sandbox:state` | Mock or outbound request exchange, log cleared, state changed |

- **Emitting from code**: inject `RealtimeService` and call `emit(room, event, payload)`.
- **Domain gateways**: a domain that needs its own messages declares another `@WebSocketGateway`. It shares the Hub's server.
