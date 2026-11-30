# azure-local · Buswatch

Local Azure emulators plus **Buswatch**, a console to inspect and operate them. Buswatch is a pnpm monorepo: an **App Shell** (Module Federation host) that loads one **microfrontend per Azure service**, each built and deployable on its own, and a NestJS **backend** (`be-services/`) that talks to the emulators and can start their containers.

```
packages/
  shared-sdk/        @buswatch/shared-sdk   contracts, event bus, remote registry, design tokens, UI primitives, Vite/Tailwind presets
  shell/             @buswatch/shell        host :5173 — activity bar, header, command palette, workspace import/export, remote error boundary
  mfe-service-bus/   @buswatch/mfe-service-bus  remote :5181 — topics, subscriptions, DLQ, composer
  mfe-storage/       @buswatch/mfe-storage      remote :5182 — Azurite containers, upload, preview
be-services/         @buswatch/be-services  NestJS monorepo — api-gateway :4000 (all domains + WebSocket Hub),
                                            svc-service-bus :4001, svc-storage :4002, svc-infra :4009,
                                            shared-backend (HotConfigService, DockerOrchestratorService)
```

`packages/` holds only the microfrontends and the shared SDK. Every backend lives in `be-services/` (see [its README](be-services/README.md)).

## Modules

The registry lives in [`packages/shared-sdk/remotes.json`](packages/shared-sdk/remotes.json): one entry per module with its package, route, port, category and icon. The shell, the Vite presets and the scripts all read it.

| # | Package | Route | Dev port | Status |
|---|---|---|---|---|
| 1 | `@buswatch/mfe-service-bus` | `/service-bus` | 5181 | built |
| 2 | `@buswatch/mfe-storage` | `/storage` | 5182 | built |
| 3 | `@buswatch/mfe-functions` | `/functions` | 5183 | pending |
| 4 | `@buswatch/mfe-telemetry` | `/telemetry` | 5184 | pending |
| 5 | `@buswatch/mfe-gateway` | `/gateway` | 5185 | pending |
| 6 | `@buswatch/mfe-vault` | `/vault` | 5186 | pending |
| 7 | `@buswatch/mfe-postgres` | `/postgres` | 5187 | pending |
| 8 | `@buswatch/mfe-sandbox` | `/sandbox` | 5188 | pending |
| 9 | `@buswatch/mfe-infra` | `/infra` | 5189 | pending |

Pending modules are already registered in the shell: they show as offline with the command that starts them.

## Prerequisites

- Node.js 22+ and pnpm 12 (`npm i -g pnpm@12`)
- Docker Engine with Compose (here it runs inside WSL, distro `archlinux`)
- Azurite from `C:\devspace\Contoso\0 - Utils\azurite` (`.\azurite.ps1 up`) for the Storage module
- `config.json` for the Service Bus emulator (git-ignored; copy it from a teammate or `config.example.json`). The emulator reads it only at startup.

## Develop

```powershell
pnpm install
docker compose up -d                       # Service Bus emulator + SQL (infrastructure only)
pnpm dev                                   # api-gateway + shell + every remote
pnpm dev:focus service-bus                 # shell + api-gateway + only the modules you name (others show offline)
pnpm --filter @buswatch/mfe-storage dev    # one remote alone, standalone at http://localhost:5182
```

Open <http://localhost:5173>. Every Vite server proxies `/api` and `/socket.io` to `BACKEND_URL` (default: the api-gateway at `http://localhost:4000`).

Infrastructure can also be started from the UI: when the emulator or Azurite is offline, the module shows **Start emulator** / **Start Azurite** (`POST /api/infra/ensure-service`). Each module has a **Settings** dialog that changes its backend configuration without a restart.

## Build and deploy

Each package builds on its own:

```powershell
pnpm --filter @buswatch/mfe-service-bus build   # packages/mfe-service-bus/dist (remoteEntry.js + assets)
pnpm --filter @buswatch/shell build
pnpm build:web                                  # shell + every existing remote into dist-web/
```

A remote's public path comes from `BUSWATCH_PUBLIC_PATH` (default: its own dev origin). The shell resolves each remoteEntry URL at runtime, in this order:

1. A URL the user set in the shell (offline card → **Change**), saved in the workspace.
2. `remotes.config.json` next to the shell's `index.html` (`build:web` writes it).
3. `http://<shell host>:<dev port>/remoteEntry.js`.

So one shell build works against any combination of deployed and locally running remotes.

### Docker

```powershell
docker compose --profile app up -d --build
```

Starts the infrastructure, `buswatch-api-gateway` and `buswatch-web`. The web container is nginx at <http://localhost:8080>: the shell at `/`, each remote at `/remotes/<id>/`, and `/api` + `/socket.io` proxied to the gateway. The gateway gets `/var/run/docker.sock`, so **Start …** buttons use the Docker API directly. Its hot configuration lives in the `buswatch-data` volume.

## Shell features

- **Activity bar**: 9 modules in 3 groups (Core Cloud, Ops & Security, Data & Infra), `Alt+1`…`Alt+9`, with a live status dot (green if its `remoteEntry.js` answers, amber if offline). Probes run every 10 s.
- **Header**:
  - Breadcrumb that each module extends with its own sub-resource.
  - Command palette (`Ctrl/⌘+K`).
  - Global correlation input: an OperationId / CorrelationId pasted there is traced across modules.
  - Workspace **Export / Import** (`buswatch-workspace.json`).
- **Command palette**: jump to modules and run actions (export, import, trace from clipboard, recheck modules, copy the start command of an offline module, reset a custom remote URL). Fully keyboard driven.
- **Resilience**: every remote is mounted behind an error boundary. Two cases:
  - **Offline**: a card shows the exact `pnpm --filter … dev` command, the remote entry URL (editable) and **Retry connection**. The module also retries on its own as soon as it comes back.
  - **Crashed**: the error is contained to that module and the rest of the shell keeps running.
- **Deep links**: module state lives in the URL query (`/service-bus?topic=…&subscription=…&subqueue=dlq`, `/storage?container=…&blob=…`). Back/forward work, and each module remembers its last location.

## Contracts (`@buswatch/shared-sdk`)

- **`BuswatchRemoteProps`**: what the shell passes to `./App`. Includes `moduleId`, `basePath`, `params`, `navigate`, `bus`, `apiBaseUrl`, `trace` and `standalone`.
- **`window.__BUSWATCH_BUS__`**: typed event bus shared by the shell and every remote. Events:

  | Event | Purpose |
  |---|---|
  | `shell:navigate` | Cross-navigation to any module with params |
  | `shell:params` | Params pushed to the mounted module |
  | `shell:breadcrumb` | A module extends the header breadcrumb |
  | `shell:toast` | Global notification |
  | `trace:correlate`, `trace:clear` | Start or stop the global trace |
  | `workspace:imported` | Modules re-read their persisted state |

- **`WorkspaceConfig`**: every `localStorage` key prefixed `buswatch.` plus the remote URL overrides.
- **`TraceContext`**: `{ correlationId, source, at }`. Service Bus filters messages by it and Storage filters blobs by it. A message's detail panel can start a trace with its CorrelationId.
- **Design system**: `tailwind-preset` (tokens from `tokens.js`), `styles.css` (buttons, inputs, labels) and `base.css` (document styles, only for the shell and standalone remotes).
- **Vite**: `defineRemoteConfig({ id })` and `defineShellConfig()`. They set up Module Federation, with `react`, `react-dom` and `@buswatch/shared-sdk` shared as singletons.

## Adding a module

See [CLAUDE.md](CLAUDE.md#mfe-blueprint-rule). In short: create `packages/mfe-<id>` with the id from `remotes.json`, a `vite.config.ts` calling `defineRemoteConfig({ id })`, and `src/App.tsx` exporting a default component that takes `BuswatchRemoteProps`. Add `src/main.tsx` for standalone mode. It then shows up in the shell, in `pnpm dev`, in `dev:focus` and in `build:web` without touching any other package.

## Backend API (api-gateway :4000)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/gateway` | Mounted domains and members per WebSocket room |
| GET | `/api/service-bus/entities`, `/stats`, `/health` | Topology from `config.json`, peek-based counts, emulator health |
| POST | `/api/service-bus/messages/peek`, `/receive`, `/send`, `/purge`, `/delete` | Messages (peek or receive & delete) |
| POST | `/api/service-bus/ensure-up` | Spin Up Emulator (emulator + SQL) and reconnect the AMQP pool |
| GET, POST, PUT, DELETE | `/api/storage/...` | Azurite containers, hierarchy listing, streaming upload, metadata, bulk delete, SAS URLs |
| POST | `/api/storage/ensure-up` | Spin Up Azurite and apply CORS |
| GET | `/api/infra/docker`, `/api/infra/containers` | Docker daemon status and containers |
| POST | `/api/infra/ensure-service`, `/api/infra/compose-up` | Start a module's infrastructure |
| GET, POST, DELETE | `/api/{service-bus,storage,infra}/config` | Hot configuration (saved in `.buswatch-data/`) |

The WebSocket Hub uses one room per module (`sb`, `storage`, …, `infra`). The SDK's `useRoom(room)` joins on mount and leaves on unmount. Service Bus live tail uses `sb:watch` / `sb:unwatch` → `sb:messages` every 3 s.

### Emulator behaviour worth knowing

These were verified against the emulator:

- **Peek cursor is server-side and shared between clients.** The API always pages from sequence 0.
- **Runtime counters are unreliable.** `getSubscriptionRuntimeProperties` reports 0 active and 0 dead-letter messages even when there are some. Counts come from peeking instead.
- **Session-enabled subscriptions need a session receiver.** A message without SessionId is dead-lettered with `Session id is null`.
- **`acceptNextSession` ignores `abortSignal`.** The API races it against `SERVICEBUS_SESSION_TIMEOUT_MS`.
- **Deleting one message adds 1 to DeliveryCount of the messages ahead of it**, because they have to be received and abandoned on the way.

### Backend defaults (environment)

These only seed the hot configuration; once a module's settings are saved, `.buswatch-data/<module>.config.json` wins.

| Variable | Default |
|---|---|
| `SERVICEBUS_CONNECTION_STRING` | local emulator (`sb://localhost`, `UseDevelopmentEmulator=true`) |
| `SERVICEBUS_CONFIG_PATH` | `../config.json` (repo root, from `be-services/`) |
| `SERVICEBUS_HEALTH_URL` | `http://localhost:5300/health` |
| `SERVICEBUS_COUNT_CAP` | `1000` |
| `SERVICEBUS_SESSION_TIMEOUT_MS` | `1500` |
| `AZURITE_CONNECTION_STRING` | dev account on `127.0.0.1:10000` |
| `AZURITE_PUBLIC_BLOB_ENDPOINT` | `http://127.0.0.1:10000/devstoreaccount1` |
| `BUSWATCH_DATA_DIR` | `../.buswatch-data` (repo root, from `be-services/`) |
| `DOCKER_HOST` | auto: `//./pipe/docker_engine` on Windows, `/var/run/docker.sock` elsewhere |
| `BUSWATCH_COMPOSE_COMMAND` | `auto` (`docker` if on PATH, else `wsl -- docker`) |
