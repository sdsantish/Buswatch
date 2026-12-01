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
| Telemetry | `/telemetry` | 5184 | svc-telemetry :4004 | Application Insights receiver (`/v2/track`), live stream, trace correlator |
| Identity & Gateway | `/gateway` | 5185 | svc-gateway :4005 | Local Entra ID (OIDC, RS256 JWT) and an APIM reverse proxy with policies |
| Key Vault | `/vault` | 5186 | svc-vault :4006 | Secrets and feature flags by label, Key Vault and App Configuration emulation, config exports |
| PostgreSQL | `/postgres` | 5187 | svc-postgres :4007 | Schema explorer, paginated tables with filters, read-only SQL runner |
| Sandbox | `/sandbox` | 5188 | svc-sandbox :4008 | External API mocks with scenarios and latency, outbound webhooks |
| Infrastructure | `/infra` | 5189 | svc-infra :4009 | Docker containers by Compose stack, CPU/RAM, logs, env and networks |

Each module has its own README in `packages/mfe-<id>/` and `be-services/svc-<id>/`.

## Prerequisites

- Node.js 22+ and pnpm 12 (`npm i -g pnpm@12`)
- Docker Engine with Compose. It can run inside WSL: when the Docker API isn't reachable from Windows, the backend and `pnpm docker:*` fall back to `wsl -- docker`.
- Optional: `config.json` with your Service Bus topology (UserConfig format, git-ignored). Without it, `config.example.json` is used. The emulator only reads it at startup.

## Run it

```bash
pnpm install
pnpm dev:infra     # Azurite, Service Bus emulator (+ SQL Server) and PostgreSQL in Docker
pnpm dev           # backend (:4000) + shell (:5173) with every module, hot reload
```

Open <http://localhost:5173>. If an emulator is down, its module shows a **Spin up** button that starts it from the UI.

| Command | What it does |
|---|---|
| `pnpm dev` | api-gateway (all domains) + shell with the 9 modules bundled in: 2 processes |
| `pnpm dev:back` / `pnpm dev:front` | Only one of the two |
| `pnpm dev:federated` | Shell + each remote on its own port, loaded through Module Federation |
| `pnpm dev:focus` | Federated, but only the modules you pick |
| `pnpm --filter @buswatch/mfe-<id> dev` | One module standalone (proxies `/api` to `BACKEND_URL`, default `:4000`) |
| `pnpm --filter @buswatch/be-services dev:<id>` | One `svc-<id>` alone on its port |

## Docker

```bash
pnpm docker:up             # emulators + buswatch-backend (:4000) + buswatch-web (:5173)
pnpm docker:infra          # only Azurite, Service Bus (+ SQL Server) and PostgreSQL
pnpm docker:federated      # + buswatch-web-federated (:8080): shell + 9 independent remote bundles
pnpm docker:remotes        # + each microfrontend standalone on 5181–5189
pnpm docker:microservices  # + each svc-* on 4001–4009
pnpm docker:logs | docker:ps | docker:down | docker:clean
```

`scripts/docker.mjs` runs `docker compose` with `--env-file .env.docker` when that file exists (see `.env.docker.example`). It uses `docker` from the PATH, or `wsl -- docker` on Windows.

- The containers reach each other by name on `buswatch-net` (`buswatch-azurite`, `buswatch-servicebus`, `buswatch-postgres`, `buswatch-backend`). The backend's environment points at those names. Settings changed in the UI are saved in the `buswatch-data` volume.
- The backend mounts `/var/run/docker.sock`, so Spin up and the Infrastructure module control the host's containers.
- The Service Bus topology (`SERVICEBUS_CONFIG_FILE`, default `config.example.json`) is mounted into both the emulator and the backend.
- On first start, `docker/seed/` fills the data volume with a working demo:
  - `GET /mock/demo/hello/:name` in the Sandbox, with three scenarios;
  - the same mock published through APIM at `/apim/demo/*`.

## Endpoints your services can use

The backend (`:4000`) also exposes the emulated Azure surfaces, so local microservices can point at it:

| Need | Point your app at |
|---|---|
| Application Insights | `APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://localhost:4000/ai/;LiveEndpoint=http://localhost:4000/live/` |
| Entra ID token / JWKS | `http://localhost:4000/entra/buswatch-local/oauth2/v2.0/token`, discovery at `…/v2.0/.well-known/openid-configuration` |
| APIM | `http://localhost:4000/apim/{prefix}/…` |
| External API mock | `http://localhost:4000/mock/{namespace}/…` |
| Key Vault / App Configuration | `GET /kv/secrets/{name}?label=…`, `GET /appconfig/kv/{key}?label=…` |
| Service Bus / Azurite / PostgreSQL | the emulators themselves: `localhost:5672`, `localhost:10000`, `localhost:5432` |

From a container, use `host.docker.internal:4000` (or `buswatch-backend:4000` inside `buswatch-net`). Then set the issuer or public base URL in that module's Settings.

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
- registration in `nest-cli.json`, `tsconfig.json`, `scripts/build-all.mjs` and the api-gateway.

## Emulator behaviour worth knowing

These were verified against the running emulators:

- **The Service Bus peek cursor is server-side and shared between clients.** The API always pages from sequence 0.
- **Runtime counters are unreliable** (0 active, 0 dead-lettered when there are messages). Counts come from peeking instead.
- **Session-enabled subscriptions need a session receiver.** A message without a SessionId is dead-lettered.
- **`acceptNextSession` ignores `abortSignal`.** The API races it against `SERVICEBUS_SESSION_TIMEOUT_MS`.
- **On WSL2 a published port accepts TCP even when the container is down.** That's why readiness checks use HTTP.
- **The Functions host's `processUptime` doesn't match the host's real uptime**, so the UI doesn't show it.
