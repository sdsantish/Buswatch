# azure-local · Buswatch

Local Azure emulators plus **Buswatch**, a console to inspect and operate them. Buswatch is a pnpm monorepo:

- an **App Shell** that hosts **one microfrontend per Azure service**. Each microfrontend can be built and deployed on its own.
- a NestJS **backend** (`be-services/`) that talks to the emulators, emulates the services that have no official emulator, and can start their containers.

```
packages/
  shared-sdk/        @buswatch/shared-sdk   contracts, event bus, registry, realtime client, design tokens, UI, Vite/Tailwind presets
  shell/             @buswatch/shell        host :5173: activity bar, header, command palette, workspace import/export
  mfe-<id>/          @buswatch/mfe-<id>     one remote per module (ports 5181–5189)
be-services/         @buswatch/be-services  NestJS monorepo: api-gateway :4000 (every domain + WebSocket Hub),
                                            svc-<id> :4001–4009 (independent deployments), shared-backend
docker/              Dockerfiles, nginx template, seed data, Postgres init script
```

## Modules

The registry lives in [`packages/shared-sdk/remotes.json`](packages/shared-sdk/remotes.json): one entry per module with its package, route, port, category and icon. The shell, the Vite presets and the scripts all read it.

| Module | Route | Remote port | Backend | What it does |
|---|---|---|---|---|
| Service Bus | `/service-bus` | 5181 | svc-service-bus :4001 | Topics, subscriptions, DLQ, live tail and a message composer on the official emulator |
| Storage | `/storage` | 5182 | svc-storage :4002 | Azurite containers, hierarchy, streaming upload, preview, metadata, SAS |
| Functions | `/functions` | 5183 | svc-functions :4003 | Local Function hosts: status, triggers, "Trigger now", HTTP runner |
| Telemetry | `/telemetry` | 5184 | svc-telemetry :4004 | Application Insights (`/v2/track`) and OpenTelemetry OTLP/HTTP (`/v1/traces`, `/v1/logs`) receiver, live stream, trace correlator |
| Identity & Gateway | `/gateway` | 5185 | svc-gateway :4005 | Local Entra ID (OIDC, RS256 JWT) and an APIM reverse proxy with policies |
| Key Vault | `/vault` | 5186 | svc-vault :4006 | Secrets and feature flags by label, Key Vault and App Configuration emulation, config exports |
| Databases | `/postgres` | 5187 | svc-postgres :4007 | PostgreSQL, SQL Server and MySQL: connections, explorer, row editing, table designer, structure and SQL |
| Sandbox | `/sandbox` | 5188 | svc-sandbox :4008 | External API mocks with scenarios, latency and callbacks; Postman-like HTTP client with environments |
| Infrastructure | `/infra` | 5189 | svc-infra :4009 | Docker containers by Compose stack, CPU/RAM, logs, env and networks |
| Container Apps | `/container-apps` | 5190 | svc-container-apps :4010 | Environments (Docker networks), revisions with rollback, live scale 0–N, ingress, Key Vault secrets, live logs. Generated Dockerfiles also copy a `local-files/` folder next to the env file to `/buswatch/files/` (local PEMs, fixtures) |

Each module has its own README in `packages/mfe-<id>/` and `be-services/svc-<id>/`.

## Prerequisites

- Node.js 22+ and pnpm 12 (`npm i -g pnpm@12`)
- Docker Engine with Compose. It can run inside WSL: when the Docker API isn't reachable from Windows, the backend and `pnpm docker:*` fall back to `wsl -- docker`.
- Optional: `config.json` with your Service Bus topology (UserConfig format, git-ignored). Without it, `config.example.json` is used. The emulator only reads it at startup.

## Run it

Locally Buswatch is **one backend and one frontend**: the api-gateway mounts every domain and the shell bundles the 9 modules. Splitting into one container per service is only for other environments (see [Split deployment](#split-deployment-other-environments)).

**With Node (development, hot reload):**

```bash
pnpm dev
```

That's the only command a fresh clone needs. It:

1. runs `pnpm install` if `node_modules` is missing;
2. starts the emulators in Docker (Azurite, Service Bus + SQL Server, PostgreSQL). It skips any emulator whose port already answers (for example your own Azurite), and without Docker it starts anyway (each module then shows **Spin up**);
3. runs the backend (<http://localhost:4000>) and the frontend (<http://localhost:5173>) with hot reload. Ctrl+C stops both.

**With Docker only (no Node):**

```bash
docker compose up -d --build      # or: pnpm docker:up
```

Starts the emulators plus `buswatch-backend` (:4000) and `buswatch-web` (:5173): 6 containers. The first start seeds a working demo:
- `GET /mock/demo/hello/:name` in the Sandbox, with three scenarios;
- the same mock published through APIM at `/apim/demo/*`.

| Command | What it does |
|---|---|
| `pnpm dev` | Emulators + backend + frontend (above) |
| `pnpm dev:app` | Backend + frontend only, no Docker |
| `pnpm dev:infra` | Emulators only |
| `pnpm dev:back` / `pnpm dev:front` | Only one of the two processes |
| `pnpm docker:up` / `docker:down` / `docker:logs` / `docker:ps` | Everything in Docker |
| `pnpm dev:federated`, `pnpm dev:focus` | Module Federation testing: each remote on its own port |
| `pnpm --filter @buswatch/mfe-<id> dev` | One module standalone (proxies `/api` to `BACKEND_URL`, default `:4000`) |

Optional settings go in `.env.docker` (copy `.env.docker.example`); `pnpm dev` and `pnpm docker:*` both read it.
- **Service Bus topology**: `config.json` at the root (UserConfig format, git-ignored) is used when it exists; otherwise `config.example.json`. The emulator and the backend read the same file.
- **Azurite data**: `AZURITE_VOLUME` reuses an existing volume (for example `azurite_azurite-data` if you already ran another Azurite compose).
- On Windows with Docker Engine inside WSL, the scripts call `wsl -- docker` automatically.

## Split deployment (other environments)

```bash
docker compose -f docker-compose.yml -f docker-compose.split.yml up -d --build   # or: pnpm docker:split
```

`docker-compose.split.yml` sits on top of the local file. It keeps the emulators and replaces the single backend and web with independent deployments behind one edge, at <http://localhost:8080> (`BUSWATCH_EDGE_PORT`):

| Container | Role |
|---|---|
| `buswatch-edge` | nginx: `/` shell, `/remotes/<id>/` each MFE, `/api/<id>/` each service, `/socket.io`, and `/v2`, `/entra`, `/apim`, `/kv`, `/appconfig`, `/mock` for your apps (`docker/nginx.edge.conf`) |
| `buswatch-svc-<id>` × 9 | One NestJS app each, same image as the backend (`BUSWATCH_APP` picks it) |
| `buswatch-mfe-<id>` × 9 | One microfrontend bundle each, with its `remoteEntry.js` |
| `buswatch-shell` | Federated shell; `remotes.config.json` points at `/remotes/<id>/remoteEntry.js` |
| `buswatch-redis` | Shares the WebSocket Hub between processes (Socket.IO Redis adapter, `REDIS_URL`) |

Every service has its own Socket.IO server, and the browser opens a single socket (routed to svc-service-bus, which serves `sb:watch`). The Redis adapter delivers events emitted by any service to that socket, so live updates work as in the single process.

`pnpm docker:split:down` stops it. `pnpm docker:clean` removes the containers and volumes of both modes.

## Endpoints your services can use

The backend (`:4000`) also exposes the emulated Azure surfaces, so local microservices can point at it:

| Need | Point your app at |
|---|---|
| Application Insights | `APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://localhost:4000/ai/;LiveEndpoint=http://localhost:4000/live/` |
| Entra ID token / JWKS | `http://localhost:4000/entra/buswatch-local/oauth2/v2.0/token`, discovery at `…/v2.0/.well-known/openid-configuration` |
| APIM | `http://localhost:4000/apim/{prefix}/…`, or `https://localhost:10443/apim/{prefix}/…` (local CA) |
| External API mock | `http://localhost:4000/mock/{namespace}/…` |
| Key Vault / App Configuration | `GET /kv/secrets/{name}?label=…`, `GET /appconfig/kv/{key}?label=…`; Key Vault SDK with managed identity: `https://vault.localtest.me:10102/` |
| Service Bus / Azurite / PostgreSQL | the emulators themselves: `localhost:5672`, `localhost:10000`, `localhost:5432` |

From a container, use `host.docker.internal:4000` (or `buswatch-backend:4000` inside `buswatch-net`). Then set the issuer or public base URL in that module's Settings.

### Managed identities and Storage RBAC

This works like Azure: the app uses `ManagedIdentityCredential` with a clientId and gets access only to what its roles allow. The code doesn't change.

1. In **Identity & Gateway → Managed identities**, create a user-assigned identity. Then use **+ Storage role** to give it a role (for example *Storage Blob Data Contributor* on a container, or `*` for the whole account). App registrations can get roles too.
2. Point the app's account URL at the HTTPS RBAC proxy: `https://localhost:10100/devstoreaccount1` (Blob) or `https://localhost:10101/devstoreaccount1` (Queue). Set the identity's client_id (for example `STORAGE_MI_CLIENT_ID`).
3. Function Apps started from **Functions → Local apps** get `IDENTITY_ENDPOINT`, `IDENTITY_HEADER` and trust in the local CA automatically:
   - Java gets `JAVA_TOOL_OPTIONS` with a truststore that holds the JDK cacerts plus the CA.
   - Node gets `NODE_EXTRA_CA_CERTS`.
   - For an app started elsewhere, copy the identity's environment from its row and trust `.buswatch-data/tls/ca.pem`.

The proxy checks the token (local tenant, audience `https://storage.azure.com`) and the role on every request. It returns the same `401`/`403 AuthorizationPermissionMismatch` errors as Azure. Role changes apply within 2 seconds. **Storage → RBAC proxy** shows every call: who made it, the action it needed and the role that allowed or denied it.

Why HTTPS: the Azure SDKs refuse to send bearer tokens over plain HTTP.

The Buswatch UI and `UseDevelopmentStorage=true` still reach Azurite directly with the account key; only the proxy enforces roles.

Key Vault works the same way: point `SecretClient` at `https://vault.localtest.me:10102/` and give the identity *Key Vault Secrets User* on the secret (or `*`). To reuse a clientId from Azure, set it when creating the identity.

Service Bus roles are not enforced. Apps talk AMQP straight to the emulator, which only accepts SAS, so enforcing roles there would need an AMQP proxy.

## Build

```bash
pnpm --filter @buswatch/mfe-<id> build   # one remote: dist/ with remoteEntry.js and a standalone index.html
pnpm --filter @buswatch/shell build      # shell with every module bundled in
pnpm build:web                           # federated: shell + each remote in dist-web/remotes/<id>/
pnpm --filter @buswatch/be-services build
```

In federated mode, the shell resolves each remoteEntry URL at runtime, in this order:

1. a URL saved by the user (offline card → **Change**);
2. `remotes.config.json` next to its `index.html`;
3. `http://<shell host>:<dev port>/remoteEntry.js`.

## Shell features

- **Activity bar**: the 9 modules in 3 groups, `Alt+1`…`Alt+9`, each with a live status dot.
- **Header**: the breadcrumb (each module extends it), the command palette (`Ctrl/⌘+K`), the global correlation input (paste an OperationId to trace it across modules) and workspace **Export / Import** (`buswatch-workspace.json`, which also carries the Gateway, Vault and Sandbox state).
- **Resilience**: every module is mounted behind an error boundary. An offline remote shows the command that starts it; a crash stays inside that module.
- **Deep links**: module state lives in the URL query (`/postgres?schema=orders&table=events`, `/telemetry?op=<id>`). Back and forward work.

## Contracts (`@buswatch/shared-sdk`)

- **`BuswatchRemoteProps`**: what the shell passes to each module's `./App` (`moduleId`, `params`, `navigate`, `bus`, `trace`, `standalone`, …).
- **Event bus** (`window.__BUSWATCH_BUS__`): `shell:navigate`, `shell:params`, `shell:breadcrumb`, `shell:toast`, `trace:correlate`, `trace:clear`, `workspace:imported`.
- **Hooks**: `useRemoteParams`, `useBreadcrumb`, `useTrace`, `useStoredState` (keys prefixed `buswatch.` are exported with the workspace), `useRoom`, `useRealtimeEvent` and `useRealtimeStatus` (one shared Socket.IO client).
- **UI**: `SettingsDialog` (hot config of any module), `SpinUpButton`, `ConfirmDialog`, `Pill`, `StatusDot`, `EmptyState`, `ErrorBanner`, plus the `.btn`, `.input`, `.label` and `.kbd` classes.
- **Vite**: `defineRemoteConfig({ id })` and `defineShellConfig()` (Module Federation with `react`, `react-dom` and the SDK as singletons).

## Adding a module

See [CLAUDE.md](CLAUDE.md). In short, a module needs three things:

- `packages/mfe-<id>` using `defineRemoteConfig({ id })` and a default-exported `App`;
- `be-services/svc-<id>` with a `HotConfigService`, class-validator DTOs and `bootstrapService`;
- registration in `nest-cli.json`, `tsconfig.json`, `scripts/build-all.mjs` and the api-gateway;
- `node scripts/gen-split.mjs`, which adds its container and edge routes to the split deployment.

## Emulator behaviour worth knowing

These were verified against the running emulators:

- **The Service Bus peek cursor is server-side and shared between clients.** The API always pages from sequence 0.
- **Runtime counters are unreliable** (0 active, 0 dead-lettered when there are messages). Counts come from peeking instead.
- **Session-enabled subscriptions need a session receiver.** A message without a SessionId is dead-lettered.
- **`acceptNextSession` ignores `abortSignal`.** The API races it against `SERVICEBUS_SESSION_TIMEOUT_MS`.
- **Entities can be created and deleted live, but only through the management endpoint (port 5300), not AMQP (5672).** What is created this way is lost when the emulator restarts (it rebuilds everything from config.json), so Buswatch also writes each change to config.json. Editing an existing entity (`updateQueue`, `updateTopic`) and runtime counters fail with a parse error, so the UI only offers create and delete.
- **Every emulator start drops and recreates its SQL databases**, so a restart always empties the queues. Entities come back from config.json; messages don't.
- **`/health` can stay `unhealthy` while AMQP and the management API work.** Buswatch then confirms the status against the management API (`/$Resources/topics` on port 5300) before showing the emulator as offline; Spin up waits on that same endpoint.
- **On WSL2 a published port accepts TCP even when the container is down.** That's why readiness checks use HTTP.
- **The Functions host's `processUptime` doesn't match the host's real uptime**, so the UI doesn't show it.
