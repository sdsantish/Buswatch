# azure-local · Buswatch

[![English](https://img.shields.io/badge/lang-English-1F6FEB?style=for-the-badge)](README.md) [![Español](https://img.shields.io/badge/idioma-Espa%C3%B1ol-6E7681?style=for-the-badge)](README.es.md)

> **Local console for the Azure emulators** · Service Bus, Storage, Functions, Application Insights, Entra ID/APIM, Key Vault, databases, external mocks, Docker and Container Apps in one place

![Node](https://img.shields.io/badge/Node-%E2%89%A522-339933) ![pnpm](https://img.shields.io/badge/pnpm-12-F69220) ![React](https://img.shields.io/badge/React-19-61DAFB) ![Vite](https://img.shields.io/badge/Vite-8%20%C2%B7%20Module%20Federation-646CFF) ![NestJS](https://img.shields.io/badge/NestJS-12-E0234E) ![Docker](https://img.shields.io/badge/Docker-Compose%20%C2%B7%20WSL-2496ED) ![Modules](https://img.shields.io/badge/modules-10-0F766E)

Buswatch runs the Azure pieces a microservice needs on the developer's machine and gives you one console to inspect and operate them. It:

- starts the **official emulators** (Service Bus + SQL Server, Azurite, PostgreSQL, optionally MySQL) in Docker, and starts them on demand from the UI (**Spin up**);
- **emulates the services that have no official emulator** inside its backend: Entra ID (OIDC, RS256 JWT, managed identities), APIM with policies, Key Vault and App Configuration, Application Insights and OTLP ingestion, external API mocks;
- runs your **Function Apps** with Core Tools and your **Container Apps** as Docker replicas, wiring identity, secrets and telemetry for you;
- keeps the same contracts as Azure (SDK wire formats, error codes, `401`/`403` shapes), so **your code doesn't change**: only the endpoints in your local configuration do;
- applies every setting **without restart** (hot configuration) and pushes every change to the UI through one WebSocket Hub.

It's a pnpm monorepo: an **App Shell** with **one microfrontend per Azure service**, and a NestJS **backend** with one service per module.

---

## Contents

1. [Architecture documentation](#architecture-documentation)
2. [Overview](#overview)
3. [Modules](#modules)
4. [Repository structure](#repository-structure)
5. [Requirements](#requirements)
6. [Run it](#run-it)
7. [Endpoints your services can use](#endpoints-your-services-can-use)
8. [Managed identities and RBAC](#managed-identities-and-rbac)
9. [Hot configuration and realtime](#hot-configuration-and-realtime)
10. [Split deployment](#split-deployment-other-environments)
11. [Build and tests](#build-and-tests)
12. [Shell and contracts](#shell-and-contracts)
13. [Adding a module](#adding-a-module)
14. [Emulator behaviour worth knowing](#emulator-behaviour-worth-knowing)
15. [Known gaps](#known-gaps)
16. [Annex: diagrams](#annex-diagrams)

---

## Architecture documentation

| Document | Contents |
|---|---|
| [**docs/diagrams/**](docs/diagrams/README.md) | Diagrams as code (Mermaid): context, containers, cross-module dependencies, local and split deployment, lifecycles and 13 sequence diagrams. Sources: [`architecture-diagrams.md`](docs/diagrams/architecture-diagrams.md) and [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md). |
| [**docs/diagrams/archify/**](docs/diagrams/README.md#interactive-archify) | Interactive views (Archify): [architecture](docs/diagrams/archify/buswatch.architecture.html), [APIM call](docs/diagrams/archify/apim-request.sequence.html) and [telemetry ingestion](docs/diagrams/archify/telemetry-ingestion.sequence.html). Open them in a browser. |
| [`be-services/README.md`](be-services/README.md) | Backend: projects and ports, hot configuration, Docker orchestration, WebSocket Hub and its events, Storage routes in detail. |
| `packages/mfe-<id>/README.md`, `be-services/svc-<id>/README.md` | One README per module, front and back. |
| [`AGENTS.md`](AGENTS.md) | Guide for coding agents and the rules for building modules: MFE blueprint, backend rule, zero placebo UI, design system, conventions. `CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` point to it. |

---

## Overview

```mermaid
flowchart LR
    DEV(["Developer<br/>browser"])
    APPS(["Your services<br/>Functions · listeners · managers"])

    subgraph BW["Buswatch"]
        SHELL["Shell :5173<br/>10 microfrontends"]
        subgraph BE["api-gateway :4000"]
            DOM["10 domain modules<br/>+ WebSocket Hub"]
            EMUL["Emulated Azure APIs<br/>/entra /apim /msi /kv /appconfig<br/>/ai /otlp /mock"]
            PX["RBAC proxies (HTTPS)<br/>Blob :10100 · Queue :10101 · Key Vault :10102"]
        end
        DATA[(".buswatch-data<br/>config · state · tls")]
    end

    subgraph DK["Docker Engine (Windows or WSL)"]
        SB[["Service Bus emulator<br/>:5672 · :5300"]]
        SQL[("SQL Server :1433")]
        AZ[("Azurite<br/>:10000-10002")]
        PG[("PostgreSQL :5432<br/>MySQL :3306")]
        ACA["Container Apps replicas<br/>buswatch-aca-&lt;env&gt;"]
    end

    DEV -->|HTTP| SHELL
    SHELL -->|/api · Socket.IO| DOM
    DOM --> DATA
    DOM -->|AMQP · management| SB
    SB --> SQL
    DOM -->|Blob REST| AZ
    DOM -->|SQL · Liquibase| PG
    DOM -->|"Docker API / wsl -- docker"| ACA
    APPS -->|AMQP| SB
    APPS -->|"token · telemetry · secrets · mocks"| EMUL
    APPS -->|managed identity bearer| PX
    PX -->|allowed calls| AZ
```

> Summary of [context](docs/diagrams/context.mmd), [containers](docs/diagrams/containers.mmd) and [local deployment](docs/diagrams/deployment-local.mmd). Interactive version with guided views: [`buswatch.architecture.html`](docs/diagrams/archify/buswatch.architecture.html), from [`buswatch.architecture.json`](docs/diagrams/archify/buswatch.architecture.json), generated with [Archify](https://github.com/tt-a1i/archify).

### Request path from the UI to an emulator

1. The shell routes `/<module>?<params>` to the module and mounts it behind an error boundary ([SD-01](docs/diagrams/sequence-diagrams/sd-01-shell-startup.mmd)).
2. The module calls `/api/<id>/…` through `apiFetch`. Vite proxies `/api` and `/socket.io` to the backend.
3. The api-gateway routes the call to the domain module. Its DTOs are `class-validator` classes (whitelist + forbidNonWhitelisted).
4. The domain service uses the client built by its `HotConfigService`: AMQP pool, `BlobServiceClient`, `pg` pool, Docker.
5. Every change is emitted to the module's room and reaches every open view ([SD-02](docs/diagrams/sequence-diagrams/sd-02-realtime-rooms.mmd)).

---

## Modules

The registry lives in [`packages/shared-sdk/remotes.json`](packages/shared-sdk/remotes.json): one entry per module with its package, route, port, category and icon. The shell, the Vite presets and the scripts all read it.

| Module | Route | Remote | Backend | What it does |
|---|---|---|---|---|
| Service Bus | `/service-bus` | 5181 | svc-service-bus :4001 | Queues, topics and subscriptions on the official emulator: create/delete (saved to `config.json`), peek, receive & delete, purge, delete one message, DLQ with reasons, replay and resubmit, composer with properties, live tail |
| Storage | `/storage` | 5182 | svc-storage :4002 | Azurite containers, virtual hierarchy, streaming upload, JSON/CSV/text/image preview, metadata, SAS, HTTPS RBAC proxy with a call log |
| Functions | `/functions` | 5183 | svc-functions :4003 | Local Function Apps run with Core Tools (build, start, stop, logs, layered settings with Key Vault references) and remote hosts: triggers, "Trigger now", HTTP runner |
| Telemetry | `/telemetry` | 5184 | svc-telemetry :4004 | Application Insights (`/v2/track`) and OTLP/HTTP (`/v1/traces`, `/v1/logs`) receiver, sender per app, live stream grouped by sender or operation, trace correlator |
| Identity & Gateway | `/gateway` | 5185 | svc-gateway :4005 | Local Entra ID (OIDC, JWKS, RS256, client_credentials), app registrations, managed identities, role assignments, APIM proxy with subscription keys, JWT and header policies |
| Key Vault | `/vault` | 5186 | svc-vault :4006 | Secrets and feature flags by label, Key Vault and App Configuration REST emulation, `.env` / `local.settings.json` / YAML exports |
| Databases | `/postgres` | 5187 | svc-postgres :4007 | PostgreSQL, SQL Server and MySQL: connections, explorer, row editing, table designer, SQL editor with presets, Liquibase |
| Sandbox | `/sandbox` | 5188 | svc-sandbox :4008 | External API mocks with scenarios, latency, dropped connections, templates and callbacks; HTTP client with collections and environments |
| Infrastructure | `/infra` | 5189 | svc-infra :4009 | Docker containers by Compose stack, CPU/RAM, logs, env, networks and mounts, start/stop/restart |
| Container Apps | `/container-apps` | 5190 | svc-container-apps :4010 | Environments (Docker networks), immutable revisions with rollback, scale 0–N, ingress, Key Vault secrets, identity, OTLP, live logs. Generated Dockerfiles copy a `local-files/` folder next to the env file to `/buswatch/files/` |

---

## Repository structure

```
azure-local/
├── packages/                     frontend (pnpm workspace)
│   ├── shared-sdk/               @buswatch/shared-sdk: contracts, event bus, registry, realtime client,
│   │                             tokens, UI, Vite/Tailwind presets, remotes.json
│   ├── shell/                    @buswatch/shell: host :5173 (activity bar, header, palette, workspace)
│   └── mfe-<id>/                 @buswatch/mfe-<id>: one remote per module (5181–5190)
├── be-services/                  @buswatch/be-services: NestJS monorepo
│   ├── api-gateway/              :4000, every domain + WebSocket Hub
│   ├── shared-backend/           HotConfigService, DockerOrchestratorService, Hub, bootstrapService
│   └── svc-<id>/                 one service per module (:4001–4010), deployable alone
├── docker/                       Dockerfiles, nginx template and edge config, seed data, Postgres init
├── docs/diagrams/                Mermaid diagrams and Archify views
├── scripts/                      dev, docker wrapper (WSL fallback), build-web, gen-split
├── docker-compose.yml            local: emulators + backend + web
├── docker-compose.split.yml      other environments: one container per service and MFE
├── config.example.json           empty Service Bus topology used when config.json doesn't exist
└── AGENTS.md                     agent guide and module rules (CLAUDE.md, GEMINI.md, Copilot point here)
```

---

## Requirements

- Node.js 22+ and pnpm 12 (`npm i -g pnpm@12`).
- Docker Engine with Compose. It can run inside WSL: when the Docker API isn't reachable from Windows, the backend and `pnpm docker:*` fall back to `wsl -- docker`.
- Optional: `config.json` with your Service Bus topology (UserConfig format, git-ignored). Without it, `config.example.json` is used. The emulator only reads it at startup.
- For local Function Apps: Azure Functions Core Tools 4 and the runtime of each app (JDK and Maven, Node or .NET).

---

## Run it

Locally Buswatch is **one backend and one frontend**: the api-gateway mounts every domain and the shell bundles the 10 modules. Splitting into one container per service is only for [other environments](#split-deployment-other-environments).

**With Node (development, hot reload):**

```bash
pnpm dev
```

That's the only command a fresh clone needs. It:

1. runs `pnpm install` if `node_modules` is missing;
2. starts the emulators in Docker (Azurite, Service Bus + SQL Server, PostgreSQL). It skips any emulator whose port already answers (for example your own Azurite). Without Docker it starts anyway, and each module then shows **Spin up**;
3. runs the backend (<http://localhost:4000>) and the frontend (<http://localhost:5173>) with hot reload. Ctrl+C stops both.

**With Docker only (no Node):**

```bash
docker compose up -d --build      # or: pnpm docker:up
```

Starts the emulators plus `buswatch-backend` (:4000) and `buswatch-web` (:5173). The first start seeds a working demo:
- `GET /mock/demo/hello/:name` in the Sandbox, with three scenarios;
- the same mock published through APIM at `/apim/demo/*`.

| Command | What it does |
|---|---|
| `pnpm dev` | Emulators + backend + frontend |
| `pnpm dev:app` | Backend + frontend only, no Docker |
| `pnpm dev:infra` | Emulators only |
| `pnpm dev:back` / `pnpm dev:front` | Only one of the two processes |
| `pnpm docker:up` / `docker:down` / `docker:logs` / `docker:ps` | Everything in Docker |
| `pnpm dev:federated`, `pnpm dev:focus` | Module Federation testing: each remote on its own port |
| `pnpm --filter @buswatch/mfe-<id> dev` | One module standalone (proxies `/api` to `BACKEND_URL`, default `:4000`) |

Optional settings go in `.env.docker` (copy `.env.docker.example`); `pnpm dev` and `pnpm docker:*` both read it.

- **Service Bus topology**: `config.json` at the root is used when it exists, otherwise `config.example.json`. The emulator and the backend read the same file.
- **Azurite data**: `AZURITE_VOLUME` reuses an existing volume (for example `azurite_azurite-data` from another Azurite compose).

> In development the backend runs in watch mode: a change under `be-services/` restarts it, and local Function Apps stop with it (see [Known gaps](#known-gaps)). Container Apps keep running.

---

## Endpoints your services can use

The backend (`:4000`) exposes the emulated Azure surfaces, so local microservices can point at it.

| Need | Point your app at |
|---|---|
| Application Insights | `APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://localhost:4000/ai/;LiveEndpoint=http://localhost:4000/live/` |
| OpenTelemetry (OTLP/HTTP) | `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4000` with `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` (the exporters add `/v1/traces` and `/v1/logs`) |
| Entra ID token / JWKS | `http://localhost:4000/entra/buswatch-local/oauth2/v2.0/token`, discovery at `…/v2.0/.well-known/openid-configuration` |
| Managed identity | `IDENTITY_ENDPOINT=http://localhost:4000/msi/token` + `IDENTITY_HEADER` (shown in Identity & Gateway) |
| APIM | `http://localhost:4000/apim/{prefix}/…`, or `https://localhost:10443/apim/{prefix}/…` (local CA) |
| External API mock | `http://localhost:4000/mock/{namespace}/…` |
| Key Vault / App Configuration | `GET /kv/secrets/{name}?label=…`, `GET /appconfig/kv/{key}?label=…`; Key Vault SDK with managed identity: `https://vault.localtest.me:10102/` |
| Service Bus / Azurite / PostgreSQL | The emulators themselves: `localhost:5672`, `localhost:10000`, `localhost:5432` |

From a container, use `host.docker.internal:4000` (or `buswatch-backend:4000` inside `buswatch-net`), then set the issuer or public base URL in that module's Settings.

**What Buswatch wires for you.** Function Apps started from **Functions → Local apps** and Container Apps get these automatically, unless the app sets its own:

| Variable | Function Apps | Container Apps |
|---|---|---|
| Telemetry | `APPLICATIONINSIGHTS_CONNECTION_STRING` with their own route `…/ai/app/<name>/`, Java agent on | `OTEL_EXPORTER_OTLP_ENDPOINT` (and the Quarkus names) with their own route `…/otlp/app/<name>` |
| Identity | `IDENTITY_ENDPOINT`, `IDENTITY_HEADER`, trust in the local CA (`JAVA_TOOL_OPTIONS` truststore or `NODE_EXTRA_CA_CERTS`) | `IDENTITY_ENDPOINT`, `IDENTITY_HEADER` |
| Secrets | Key Vault references resolved against Buswatch Key Vault | `secretref:` and Key Vault references resolved against Buswatch Key Vault |

With the per-app route, Telemetry shows the app as the sender of every item, even when the SDK reports no role name ([SD-07](docs/diagrams/sequence-diagrams/sd-07-telemetry-ingestion.mmd)).

---

## Managed identities and RBAC

This works like Azure: the app uses `ManagedIdentityCredential` with a clientId and gets access only to what its roles allow. The code doesn't change ([SD-09](docs/diagrams/sequence-diagrams/sd-09-managed-identity-rbac.mmd)).

1. In **Identity & Gateway → Managed identities**, create a user-assigned identity. Use **+ Storage role** to give it a role (for example *Storage Blob Data Contributor* on a container, or `*` for the whole account). App registrations can get roles too.
2. Point the app's account URL at the HTTPS RBAC proxy: `https://localhost:10100/devstoreaccount1` (Blob) or `https://localhost:10101/devstoreaccount1` (Queue). Set the identity's client_id (for example `STORAGE_MI_CLIENT_ID`).
3. Function Apps started from Buswatch get the identity environment and the CA trust automatically. For an app started elsewhere, copy the identity's environment from its row and trust `.buswatch-data/tls/ca.pem`.

The proxy checks the token (local tenant, audience `https://storage.azure.com`) and the role on every request. It returns the same `401` / `403 AuthorizationPermissionMismatch` errors as Azure. Role changes apply within 2 seconds. **Storage → RBAC proxy** shows every call: who made it, the action it needed and the role that allowed or denied it.

- **Why HTTPS**: the Azure SDKs refuse to send bearer tokens over plain HTTP.
- The Buswatch UI and `UseDevelopmentStorage=true` still reach Azurite directly with the account key; only the proxy enforces roles.
- **Key Vault** works the same way: point `SecretClient` at `https://vault.localtest.me:10102/` and give the identity *Key Vault Secrets User* on the secret (or `*`). To reuse a clientId from Azure, set it when creating the identity.
- **Service Bus roles are not enforced.** Apps talk AMQP straight to the emulator, which only accepts SAS; enforcing roles there would need an AMQP proxy.

---

## Hot configuration and realtime

| Mechanism | Detail |
|---|---|
| Hot configuration | Every backend module extends `HotConfigService<T>`. Defaults come from environment variables; saved values live in `.buswatch-data/<module>.config.json` (atomic write). `GET/POST/DELETE /api/<module>/config`. The reload rebuilds clients without restart and **rolls back** file, state and clients if it fails ([SD-03](docs/diagrams/sequence-diagrams/sd-03-hot-config.mmd)). Each module has a **Settings** button. |
| Spin Up | `DockerOrchestratorService.ensureStack` starts existing containers, creates missing ones or runs Compose, then waits on an HTTP readiness probe ([SD-04](docs/diagrams/sequence-diagrams/sd-04-spin-up.mmd)). |
| WebSocket Hub | One Socket.IO server per process; rooms `sb`, `storage`, `functions`, `telemetry`, `gateway`, `vault`, `postgres`, `sandbox`, `infra`, `container-apps`. Events are typed in `shared-sdk/src/realtime.ts`; the full list is in [`be-services/README.md`](be-services/README.md#websocket-hub). |
| State | `.buswatch-data/` (`BUSWATCH_DATA_DIR`): module config, Gateway/Vault/Sandbox/Postgres/Container Apps/Functions state, local CA and certificates (`tls/`). |

---

## Split deployment (other environments)

```bash
docker compose -f docker-compose.yml -f docker-compose.split.yml up -d --build   # or: pnpm docker:split
```

`docker-compose.split.yml` sits on top of the local file. It keeps the emulators and replaces the single backend and web with independent deployments behind one edge, at <http://localhost:8080> (`BUSWATCH_EDGE_PORT`) ([diagram](docs/diagrams/deployment-split.mmd)):

| Container | Role |
|---|---|
| `buswatch-edge` | nginx: `/` shell, `/remotes/<id>/` each MFE, `/api/<id>/` each service, `/socket.io`, and `/v2`, `/ai`, `/v1`, `/otlp`, `/live`, `/entra`, `/apim`, `/kv`, `/appconfig`, `/mock` for your apps (`docker/nginx.edge.conf`) |
| `buswatch-svc-<id>` | One NestJS app each, same image as the backend (`BUSWATCH_APP` picks it) |
| `buswatch-mfe-<id>` | One microfrontend bundle each, with its `remoteEntry.js` |
| `buswatch-shell` | Federated shell; `remotes.config.json` points at `/remotes/<id>/remoteEntry.js` |
| `buswatch-redis` | Shares the WebSocket Hub between processes (Socket.IO Redis adapter, `REDIS_URL`) |

Every service has its own Socket.IO server and the browser opens a single socket. The Redis adapter delivers events emitted by any service to that socket, so live updates work as in the single process. After adding a module, `node scripts/gen-split.mjs` regenerates its services and edge routes from `remotes.json`.

`pnpm docker:split:down` stops it. `pnpm docker:clean` removes the containers and volumes of both modes.

---

## Build and tests

```bash
pnpm --filter @buswatch/mfe-<id> build   # one remote: dist/ with remoteEntry.js and a standalone index.html
pnpm --filter @buswatch/shell build      # shell with every module bundled in
pnpm build:web                           # federated: shell + each remote in dist-web/remotes/<id>/
pnpm --filter @buswatch/be-services build
pnpm typecheck                           # every package
pnpm --filter @buswatch/be-services test # Vitest specs of the backend (*.spec.ts)
```

In federated mode, the shell resolves each `remoteEntry` URL at runtime, in this order:

1. a URL saved by the user (offline card → **Change**);
2. `remotes.config.json` next to its `index.html`;
3. `http://<shell host>:<dev port>/remoteEntry.js`.

---

## Shell and contracts

**Shell**

- **Activity bar**: the 10 modules in 3 groups (core, ops, data), `Alt+1`…`Alt+0`, each with a live status dot.
- **Header**: breadcrumb (each module extends it), command palette (`Ctrl/⌘+K`), global correlation input (paste an OperationId to trace it across modules) and workspace **Export / Import** (`buswatch-workspace.json`, [SD-13](docs/diagrams/sequence-diagrams/sd-13-workspace.mmd)).
- **Resilience**: every module is mounted behind an error boundary. An offline remote shows the command that starts it; a crash stays inside that module.
- **Deep links**: module state lives in the URL query (`/postgres?schema=public&table=orders`, `/telemetry?op=<id>`). Back and forward work.

**`@buswatch/shared-sdk`**

- **`BuswatchRemoteProps`**: what the shell passes to each module's `./App` (`moduleId`, `params`, `navigate`, `bus`, `trace`, `standalone`, …).
- **Event bus** (`window.__BUSWATCH_BUS__`): `shell:navigate`, `shell:params`, `shell:breadcrumb`, `shell:toast`, `trace:correlate`, `trace:clear`, `workspace:imported`.
- **Hooks**: `useRemoteParams`, `useBreadcrumb`, `useTrace`, `useStoredState` (keys prefixed `buswatch.` travel with the workspace), `useRoom`, `useRealtimeEvent`, `useRealtimeStatus`.
- **HTTP**: `apiFetch` throws `ApiError` with method, route, status and kind (`unreachable`, `backend-unavailable`, `server`, `client`) and a readable message.
- **UI**: `SettingsDialog`, `SpinUpButton`, `ConfirmDialog`, `Pill`, `StatusDot`, `EmptyState`, `ErrorBanner`, plus the `.btn`, `.input`, `.label`, `.kbd` and `.icon-btn` classes.
- **Vite**: `defineRemoteConfig({ id })` and `defineShellConfig()` (Module Federation with `react`, `react-dom` and the SDK as singletons).

---

## Adding a module

The full rules are in [AGENTS.md](AGENTS.md). In short:

- `packages/mfe-<id>` using `defineRemoteConfig({ id })` and a default-exported `App` (Settings button, Spin up when it has a container, `useRoom`, `config:reloaded`);
- `be-services/svc-<id>` with a `HotConfigService`, `class-validator` DTOs and `bootstrapService`;
- registration in `remotes.json`, `nest-cli.json`, `tsconfig.json`, `scripts/build-all.mjs` and the api-gateway;
- `node scripts/gen-split.mjs`, which adds its container and edge routes to the split deployment.

---

## Emulator behaviour worth knowing

Verified against the running emulators:

- **The Service Bus peek cursor is server-side and shared between clients.** The API always pages from sequence 0.
- **Runtime counters are unreliable** (0 active, 0 dead-lettered when there are messages). Counts come from peeking instead.
- **Session-enabled subscriptions need a session receiver.** A message without a SessionId is dead-lettered.
- **`acceptNextSession` ignores `abortSignal`.** The API races it against `SERVICEBUS_SESSION_TIMEOUT_MS`.
- **Entities can be created and deleted live, but only through the management endpoint (port 5300), not AMQP (5672).** What is created this way is lost when the emulator restarts (it rebuilds everything from `config.json`), so Buswatch also writes each change to `config.json`. Editing an existing entity and the runtime counters fail with a parse error, so the UI only offers create and delete.
- **SQL filters support `LIKE` and `IS NULL`.**
- **Every emulator start drops and recreates its SQL databases**, so a restart always empties the queues. Entities come back from `config.json`; messages don't.
- **`/health` can stay `unhealthy` while AMQP and the management API work.** Buswatch confirms the status against the management API (`/$Resources/topics` on port 5300) before showing the emulator as offline; Spin up waits on that same endpoint.
- **On WSL2 a published port accepts TCP even when the container is down.** That's why readiness checks use HTTP.
- **The Functions host's `processUptime` doesn't match the host's real uptime**, so the UI doesn't show it.
- **`java.net.http` offers `Upgrade: h2c` on plain-HTTP POSTs.** The Container Apps ingress strips non-WebSocket upgrades so those requests don't hang.

---

## Known gaps

Findings of the parity audit (2026-12-03). None of them is a disconnected UI element; they are missing features or bugs.

| Module | Gap |
|---|---|
| Functions | Local apps stop when the backend restarts and don't start again; their registrations are not exported with the workspace |
| Telemetry | `LiveEndpoint=/live/` has no handler (404); no waterfall view or Custom Dimensions filter |
| Service Bus | Resubmit from a subscription's DLQ sends to the topic (every matching subscription gets a copy); no scheduled messages, per-message TTL or batch send |
| Storage | Upload and "new blob" overwrite without asking; Content-Type of an existing blob can't be edited |
| Identity & Gateway | No rate limit or quota policy in APIM |
| Key Vault | `version` is a counter: previous versions can't be read; no soft delete |
| Databases | Liquibase rollback is fixed to 1 changeset; no index/FK/trigger view; no result export |
| Sandbox | No HMAC signing; no conditional matching by query, header or body |
| Infrastructure | Logs are polled every 2 s; environment values are not masked |
| Container Apps | Single revision mode only (no traffic split); no health probes or scale rules |

---

## Annex: diagrams

Full catalog in [`docs/diagrams/README.md`](docs/diagrams/README.md). The `.mmd` files are extracted from [`architecture-diagrams.md`](docs/diagrams/architecture-diagrams.md) and [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md) with `node docs/diagrams/extract-mmd.mjs`: edit the documents, not the `.mmd` files.

### Architecture

| View | File |
|---|---|
| System context | [`context.mmd`](docs/diagrams/context.mmd) |
| Modules and backend services | [`containers.mmd`](docs/diagrams/containers.mmd) |
| Cross-module dependencies | [`cross-module.mmd`](docs/diagrams/cross-module.mmd) |
| Local deployment | [`deployment-local.mmd`](docs/diagrams/deployment-local.mmd) |
| Split deployment | [`deployment-split.mmd`](docs/diagrams/deployment-split.mmd) |
| Local Function App lifecycle | [`lifecycle-function-app.mmd`](docs/diagrams/lifecycle-function-app.mmd) |
| Container App revision lifecycle | [`lifecycle-revision.mmd`](docs/diagrams/lifecycle-revision.mmd) |
| Hot configuration lifecycle | [`lifecycle-hot-config.mmd`](docs/diagrams/lifecycle-hot-config.mmd) |
| Interactive architecture (Archify) | [`.html`](docs/diagrams/archify/buswatch.architecture.html) · [`.json`](docs/diagrams/archify/buswatch.architecture.json) |

### Sequences

All of them, with the context of each scenario, in [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md).

| ID | Flow | File |
|---|---|---|
| SD-01 | Shell startup and module mount | [`sd-01`](docs/diagrams/sequence-diagrams/sd-01-shell-startup.mmd) |
| SD-02 | Realtime rooms and events | [`sd-02`](docs/diagrams/sequence-diagrams/sd-02-realtime-rooms.mmd) |
| SD-03 | Hot configuration change with rollback | [`sd-03`](docs/diagrams/sequence-diagrams/sd-03-hot-config.mmd) |
| SD-04 | Spin Up of an emulator | [`sd-04`](docs/diagrams/sequence-diagrams/sd-04-spin-up.mmd) |
| SD-05 | Service Bus peek and resubmit from the DLQ | [`sd-05`](docs/diagrams/sequence-diagrams/sd-05-servicebus-peek-resubmit.mmd) |
| SD-06 | Service Bus live tail | [`sd-06`](docs/diagrams/sequence-diagrams/sd-06-servicebus-live-tail.mmd) |
| SD-07 | Telemetry ingestion and sender attribution | [`sd-07`](docs/diagrams/sequence-diagrams/sd-07-telemetry-ingestion.mmd) · [Archify](docs/diagrams/archify/telemetry-ingestion.sequence.html) |
| SD-08 | APIM call with a local Entra ID token | [`sd-08`](docs/diagrams/sequence-diagrams/sd-08-apim-entra.mmd) · [Archify](docs/diagrams/archify/apim-request.sequence.html) |
| SD-09 | Managed identity to Storage through the RBAC proxy | [`sd-09`](docs/diagrams/sequence-diagrams/sd-09-managed-identity-rbac.mmd) |
| SD-10 | External API mock with scenario and callbacks | [`sd-10`](docs/diagrams/sequence-diagrams/sd-10-sandbox-mock.mmd) |
| SD-11 | Local Function App start | [`sd-11`](docs/diagrams/sequence-diagrams/sd-11-function-app-start.mmd) |
| SD-12 | Container App revision deploy | [`sd-12`](docs/diagrams/sequence-diagrams/sd-12-container-app-deploy.mmd) |
| SD-13 | Workspace export and import | [`sd-13`](docs/diagrams/sequence-diagrams/sd-13-workspace.mmd) |

### SD-08 — APIM call with a local Entra ID token

```mermaid
sequenceDiagram
    autonumber
    participant APP as Client app
    participant ENT as Entra ID (local)
    participant APIM as APIM proxy
    participant BE as Backend API

    APP->>ENT: POST oauth2/v2.0/token (client_credentials)
    ENT-->>APP: RS256 access token
    APP->>APIM: subscription key + Bearer
    alt Key missing, unknown or revoked
        APIM-->>APP: 401
    else JWT invalid · scope or role missing
        APIM-->>APP: 401 · 403
    else Policies pass
        APIM->>BE: forward + traceparent, x-consumer-app, injected headers
        BE-->>APIM: response
        APIM-->>APP: response + x-correlation-id
    end
```

> Full diagram, with the traffic log and Telemetry, in [SD-08](docs/diagrams/sequence-diagrams/sd-08-apim-entra.mmd).

### LC-01 — Local Function App

```mermaid
stateDiagram-v2
    [*] --> stopped
    stopped --> building : Start with build
    stopped --> starting : Start
    building --> starting : build ok
    building --> crashed : build failed
    starting --> running : /admin/host/status answers
    running --> crashed : process exits
    running --> stopped : Stop · backend restart
    crashed --> starting : Start / Restart
```

### Rendering the diagrams

- **Mermaid**: GitHub and Azure DevOps render the Markdown blocks. In VS Code use *Markdown Preview Mermaid Support* or *Mermaid Chart*, or `npx -p @mermaid-js/mermaid-cli mmdc -i <file>.mmd -o <file>.svg`.
- **Archify**: open the `.html` files in a browser; they need no server or network.
