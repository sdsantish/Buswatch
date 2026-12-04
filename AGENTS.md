# AGENTS.md · Buswatch (azure-local)

The guide for any coding agent (Codex, Claude Code, Copilot, Gemini, Cursor, …) working in this repository. Read it fully before you change anything. `CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` point here; this file is the source of truth.

If `AGENTS.local.md` exists at the root, read it too. It is git-ignored and holds the owner's private working context: the projects tested with Buswatch, how they are wired, and demo procedures. Never commit it, and never copy its content into tracked files.

---

## 1. What Buswatch is

A **local console for the Azure emulators**. It runs on a developer's machine the Azure pieces a microservice needs, and gives one UI to inspect and operate them:

- **Official emulators in Docker**: Service Bus (+ SQL Server), Azurite, PostgreSQL, optionally MySQL. The UI starts them on demand (**Spin up**).
- **Emulated inside the backend** (no official emulator exists): Entra ID (OIDC, RS256 JWT, managed identities), APIM with policies, Key Vault and App Configuration, Application Insights + OTLP ingestion, external API mocks (Sandbox), HTTPS RBAC proxies for Blob/Queue/Key Vault.
- **Runs the user's workloads**: local **Function Apps** with Azure Functions Core Tools, and **Container Apps** as Docker replicas, with identity, secrets and telemetry wired automatically.
- **Same contracts as Azure** (SDK wire formats, error codes, `401`/`403` shapes): the services under test don't change code, only endpoints in their local config.
- **Hot configuration** for every module (no restart) and **one WebSocket Hub** that pushes every change to the UI.

The full user-facing documentation is [README.md](README.md) (English) / [README.es.md](README.es.md) (Spanish). Backend internals: [be-services/README.md](be-services/README.md). Diagrams: [docs/diagrams/README.md](docs/diagrams/README.md).

---

## 2. Repository map

pnpm monorepo, Node ≥ 22, pnpm 12, ESM everywhere.

```
azure-local/
├── packages/                      FRONTEND ONLY (React 19, Vite 8, Module Federation, Tailwind)
│   ├── shared-sdk/                @buswatch/shared-sdk — contracts, event bus, registry, realtime client,
│   │   ├── remotes.json           ← THE module registry (id, package, route, port, category, icon)
│   │   └── src/                   http.ts (apiFetch/ApiError), realtime.ts (typed Socket.IO events),
│   │                              hooks.ts, bus.ts, backend.ts (InfraService ids), workspace.ts,
│   │                              tokens.ts, ui/ (SettingsDialog, SpinUpButton, primitives, resizable)
│   ├── shell/                     @buswatch/shell — host :5173 (activity bar, header, palette, workspace)
│   └── mfe-<id>/                  @buswatch/mfe-<id> — one remote per module (ports 5181–5190)
├── be-services/                   BACKEND — NestJS 12 monorepo (ESM, nest-cli monorepo mode, tsc builder)
│   ├── api-gateway/               :4000 — mounts EVERY domain module + the WebSocket Hub (used locally)
│   ├── shared-backend/            HotConfigService, DockerOrchestratorService, RealtimeService/Hub, bootstrapService
│   └── svc-<id>/                  one domain per module (:4001–4010), each deployable alone
├── docker/                        Dockerfiles, nginx (static + edge), seed data, Postgres init
├── docs/diagrams/                 Mermaid sources (*.md → extracted *.mmd) + Archify interactive HTML
├── scripts/                       dev.mjs, dev-focus.mjs, docker.mjs (WSL fallback), build-web.mjs, gen-split.mjs, env.mjs
├── docker-compose.yml             local: emulators + backend + web
├── docker-compose.split.yml       other environments: one container per svc and per MFE behind buswatch-edge
├── config.example.json            empty Service Bus topology used when config.json is absent
└── .buswatch-data/                runtime state (git-ignored): module configs, app registries, TLS CA, vault
```

### Modules

| id (route) | Remote port | Backend | Responsibility |
|---|---|---|---|
| `service-bus` | 5181 | svc-service-bus :4001 | Queues/topics/subscriptions on the emulator: create/delete, peek, receive & delete, purge, DLQ, replay/resubmit, composer, live tail |
| `storage` | 5182 | svc-storage :4002 | Azurite containers and blobs, streaming upload, previews, metadata, SAS, HTTPS RBAC proxy |
| `functions` | 5183 | svc-functions :4003 | Local Function Apps (build/start/stop/restart/logs, layered settings, Key Vault refs) and remote hosts (triggers, invoke, HTTP runner) |
| `telemetry` | 5184 | svc-telemetry :4004 | App Insights `/v2/track` + OTLP `/v1/traces` `/v1/logs` receiver, live stream, correlator |
| `gateway` | 5185 | svc-gateway :4005 | Local Entra ID, app registrations, managed identities, role assignments, APIM proxy with policies |
| `vault` | 5186 | svc-vault :4006 | Secrets and flags by label, Key Vault / App Configuration REST, exports |
| `postgres` (title "Databases") | 5187 | svc-postgres :4007 | PostgreSQL, SQL Server, MySQL: connections, explorer (tables, views, functions, procedures, triggers, indexes, sequences), row editing, table designer, SQL editor, Liquibase |
| `sandbox` | 5188 | svc-sandbox :4008 | External API mocks (scenarios, latency, drops, callbacks) + Postman-like HTTP client |
| `infra` | 5189 | svc-infra :4009 | Docker containers by Compose stack, stats, logs, inspect, actions, `ensure-service` |
| `container-apps` | 5190 | svc-container-apps :4010 | ACA environments (Docker networks), revisions, scale 0–N, ingress, secrets, identity, OTLP, live logs |

### Surfaces exposed by the backend (:4000) to the services under test

`/ai/…` and `/v2/track` (App Insights), `/v1/traces` `/v1/logs` `/otlp/app/<name>` (OTLP), `/entra/<tenant>/…` (tokens, JWKS), `/msi/token` (managed identity), `/apim/<prefix>/…` (also `https://localhost:10443`), `/kv/…`, `/appconfig/…`, `/mock/<namespace>/…`. RBAC proxies: Blob `https://localhost:10100`, Queue `:10101`, Key Vault `https://vault.localtest.me:10102`. Emulators: Service Bus AMQP `5672` + management `5300`, Azurite `10000-10002`, PostgreSQL `5432`, SQL Server `1433`, MySQL `3306`.

---

## 3. Running, building, verifying

| Goal | Command |
|---|---|
| Everything for development (installs if needed, starts emulators, backend :4000 + shell :5173 with hot reload) | `pnpm dev` |
| Backend + frontend without Docker | `pnpm dev:app` |
| Only backend / only frontend | `pnpm dev:back` / `pnpm dev:front` |
| One microfrontend standalone | `pnpm --filter @buswatch/mfe-<id> dev` |
| Typecheck everything | `pnpm run typecheck` (note: `pnpm -s` is not supported by this pnpm) |
| Typecheck one package | `pnpm --filter @buswatch/mfe-<id> typecheck` · `pnpm --filter @buswatch/be-services typecheck` |
| Backend unit tests (Vitest, `*.spec.ts`) | `pnpm --filter @buswatch/be-services test` |
| Backend lint | `pnpm --filter @buswatch/be-services lint` (oxlint) |
| Build | `pnpm --filter @buswatch/shell build`, `pnpm build:web`, `pnpm --filter @buswatch/be-services build` |
| Full Docker | `pnpm docker:up` / `docker:down` / `docker:logs` / `docker:ps` |
| Split deployment | `pnpm docker:split` (edge on :8080) |
| Regenerate diagrams `.mmd` | `node docs/diagrams/extract-mmd.mjs` (edit the `.md` sources, never the `.mmd`) |

Do not run `npx tsc` from the root: it resolves the wrong TypeScript. Use the package scripts above.

**Definition of done for a change:** typecheck passes for every package you touched; backend tests pass if you touched `be-services`; if it's UI, it works against the real running emulator (see "Zero placebo UI"); docs updated when behaviour, routes, ports or config fields change (README.md **and** README.es.md stay in sync, plus the module README).

### The backend is probably already running — be careful

The owner usually has `pnpm dev` running. The api-gateway runs `nest start --watch`:

- **Any edit under `be-services/` restarts the backend, and every local Function App started from Buswatch stops with it** (they don't restart by themselves — known gap). Container Apps keep running.
- After backend edits, tell the user which Function Apps need to be started again (`GET /api/functions/apps` shows `status`; `POST /api/functions/apps/:id/start` starts one) — but **don't start, stop or restart the user's processes, containers or apps yourself unless they ask** (see §9).
- Frontend edits hot-reload; no side effects.

You can inspect live state through the backend API without touching anything, e.g. `GET http://localhost:4000/api/service-bus/stats`, `GET /api/functions/apps`, `GET /api/infra/containers`, `GET /api/container-apps`.

---

## 4. Architecture rules (mandatory)

### Deployment shape

- **Local** (`pnpm dev`, `docker-compose.yml`): one backend (api-gateway with every domain) and one frontend (shell with every module bundled), plus emulators. **Don't add per-module processes or containers to the local setup.**
- **Other environments** (`docker-compose.split.yml` on top): one container per `svc-*` and per MFE behind `buswatch-edge`, WebSocket Hub shared through Redis (`REDIS_URL`). After adding a module run `node scripts/gen-split.mjs`.

### Zero placebo UI

Every element must work with real data from the emulators or real client-side logic. If the emulator can't provide a metric, compute it client-side from real data or leave the element out. **Verify emulator behaviour against the running emulator before designing around it** — several SDK features behave differently there (README → "Emulator behaviour worth knowing"). No mock data, no fake counters, no buttons that do nothing.

### MFE blueprint (frontend)

Every functional module is an independent package, never a standalone app or a page inside the shell:

1. `packages/mfe-<id>` with its own `package.json` (`@buswatch/mfe-<id>`), `tsconfig.json` (extends `../../tsconfig.base.json`) and `vite.config.ts` = `defineConfig(defineRemoteConfig({ id: '<id>' }))` from `@buswatch/shared-sdk/vite`. That exposes `./App` on the port in `shared-sdk/remotes.json` and shares `react`, `react-dom` and `@buswatch/shared-sdk` as singletons. Copy `tailwind.config.js` and `postcss.config.js` from an existing remote.
2. `src/App.tsx` default-exports a component taking `BuswatchRemoteProps`:
   - deep-link params with `useRemoteParams(props)`, changed with `props.navigate` (module state lives in the URL query);
   - sub-resource breadcrumb with `useBreadcrumb(id, [...])`;
   - notifications with `toast` from the SDK (never mount its own `<Toaster>`);
   - `useTrace()` to react to global correlation ids;
   - cross-navigation with `bus.emit('shell:navigate', …)`;
   - imports `./index.css`, which has no `@tailwind base`.
3. `src/main.tsx` renders `<StandaloneHarness>` + `<App {...createStandaloneProps('<id>')} />` and imports `standalone.css`.
4. Per-viewer state only in `localStorage` keys prefixed `buswatch.` (via `useStoredState`) so workspace export/import covers it. When state lives in the backend (Gateway, Vault, Sandbox, Postgres connections…), mirror it to `buswatch.<id>.state` after every load/change, and on `workspace:imported` with that key `PUT /api/<id>/state`.
5. Backend-backed modules must have: a **Settings** button opening `<SettingsDialog base="/api/<id>" …>`; a **Spin up** button (`<SpinUpButton service="<id>">`) when its emulator/container is offline; `useRoom('<room>')` while mounted; `useRealtimeEvent('config:reloaded', …)` to refetch. Never open a raw socket: use `getRealtime()`.
6. HTTP only through `apiFetch` (throws `ApiError` with method, route, status, kind). Types for the backend contract live in the module's `src/api.ts` and must mirror the backend DTOs/interfaces exactly.

**Do not change the shell to add a module**: the entry in `remotes.json` already makes it appear in the activity bar, palette, `pnpm dev`, `dev:focus` and `build:web`.

### Backend rule (be-services)

1. `src/<area>/<area>.module.ts`: domain module, controllers under `@Controller('api/<id>')`, DTOs as **`class-validator` classes** (never interfaces: the global `ValidationPipe` uses whitelist + forbidNonWhitelisted, so an undeclared field is a 400). Exported from `src/index.ts`.
2. `src/app.module.ts` (`SharedBackendModule` + domain module) and `src/main.ts` (`bootstrapService(..., { port: 40xx })`). Raw-body routes (ingestion, proxies, mocks) go in `rawBodyRoutes`, exported from `src/index.ts` and passed by `api-gateway/src/main.ts`. Register the project in `nest-cli.json`, the alias `@buswatch/svc-<id>` in `tsconfig.json`, add it to `scripts/build-all.mjs`, import the domain module in `api-gateway/src/app.module.ts` (plus the `DOMAINS` list).
3. Configuration through a `HotConfigService<T>` subclass: `defaults()` from env; `onConfigReload(next, previous)` recreates clients/pools (`previous` undefined at startup); `dispose()` closes them; exposed with `createConfigController('api/<id>', XConfigService)`. **Never read connection settings from `process.env` elsewhere.** Saved values: `.buswatch-data/<module>.config.json`; failed reloads roll back.
4. Realtime: inject `RealtimeService` and `emit(room, event, payload)`. Per-socket streams use their own `@WebSocketGateway({ cors: corsOptions })` with `<room>:<action>` events. **Type every new event** in `RealtimeServerEvents` / `RealtimeClientEvents` in `shared-sdk/src/realtime.ts`.
5. Emulator/container modules: add a preset to `svc-infra/src/infra/infra.service.ts` (containers, an **HTTP** readiness URL — TCP alone lies on WSL2 — and whether it can be created directly or needs `composeFiles[<id>]`), then add the id to `InfraService` in `shared-sdk/src/backend.ts`. Non-HTTP readiness (PostgreSQL) → own `POST /api/<id>/start` returning `EnsureServiceResult`, passed to `<SpinUpButton ensure={…}>`.
6. Docker access only through `DockerOrchestratorService` (`containerAction`, `runDockerCli`, `client`, `ensureStack`, `ensureContainerRunning`, `composeUp`). It falls back to the docker CLI (`docker` or `wsl -- docker`) — **Docker Engine runs inside WSL on the owner's machine**, so the API is usually unreachable and the CLI path is the real one.
7. Container names are the compose service names: `buswatch-azurite`, `buswatch-mssql`, `buswatch-servicebus`, `buswatch-postgres`, `buswatch-backend`, `buswatch-web`, `buswatch-mysql`. Use them in presets and defaults.
8. Browser-facing routes outside `/api/<id>` (like `/v2/track`, `/mock`) must be added to `NATIVE` in `scripts/gen-split.mjs`.
9. Multi-engine code (svc-postgres): each engine is a driver under `src/postgres/drivers/` implementing the `driver.ts` interfaces. A new capability must be implemented for **postgres, sqlserver and mysql**, and the shape mirrored in `packages/mfe-postgres/src/api.ts`.

### Design system

Base `#090C10`, surfaces `#11151C`, hairline borders `rgba(255,255,255,0.08)`, accents emerald `#10B981`, amber `#F59E0B`, blue `#3B82F6`, Inter + JetBrains Mono. Use the SDK tokens and the `.btn`, `.input`, `.label`, `.kbd`, `.icon-btn` classes and `lucide-react` icons. No new colors, no new UI libraries. Panels are resizable (`ui/resizable.tsx`); follow the patterns of neighbouring modules before inventing one.

---

## 5. Emulator facts (verified — don't relearn them the hard way)

- Service Bus **peek cursor is server-side and shared**; the API always pages from sequence 0.
- **Runtime counters are unreliable** (report 0); counts come from peeking.
- Session-enabled subscriptions need a session receiver; a message without SessionId is dead-lettered. `acceptNextSession` ignores `abortSignal`.
- Entities can be created/deleted live **only via the management endpoint (5300)**, and are lost on emulator restart, so Buswatch also writes them to `config.json`. Editing existing entities fails in the emulator → UI only offers create/delete.
- **Every emulator start drops its SQL databases**: a restart empties all queues; entities come back from `config.json`, messages don't.
- `/health` can stay `unhealthy` while AMQP works; status is confirmed with the management API.
- **WSL2: a published port accepts TCP even when the container is down** → readiness is always HTTP.
- Functions host `processUptime` is wrong → not shown.
- `java.net.http` sends `Upgrade: h2c` on plain HTTP POSTs → the Container Apps ingress strips non-WebSocket upgrades.

### Useful backend API shapes (for scripts and diagnosis)

- `POST /api/service-bus/messages/peek` body `{ entityType: 'queue'|'subscription', entityName, subscriptionName?, subQueue: 'active'|'deadLetter', maxMessages }` → `{ messages, total }`. `POST …/messages/purge` same targeting. `GET /api/service-bus/stats`, `GET /api/service-bus/entities`.
- `POST /api/postgres/connections/{id}/query` body `{ database, sql }` → `{ rows, fields, rowCount, … }`. `GET /api/postgres/connections/{id}/schemas?database=` → `{ schemas: [{ name, tables, objects }] }`.
- `GET /api/functions/apps`; `POST /api/functions/apps/:id/start|stop|restart`; `GET /api/functions/apps/:id/logs`.
- `GET /api/infra/containers`; `GET /api/container-apps`.

---

## 6. Known gaps (as of 2026-12)

Functions: local apps stop on backend restart and don't come back; not exported with the workspace. Telemetry: `/live/` has no handler; no waterfall. Service Bus: resubmit from a subscription DLQ sends to the topic (all subscriptions get a copy); no scheduled messages/TTL/batch. Storage: upload overwrites without asking. Gateway: no rate-limit policy. Vault: versions are a counter, no soft delete. Databases: Liquibase rollback fixed to 1 changeset; no FK view or result export. Sandbox: no HMAC, no conditional matching. Infra: logs polled every 2 s, env values unmasked. Container Apps: single revision mode, no probes or scale rules.

Fix a gap only when asked; when you fix one, update the "Known gaps" table in both READMEs.

---

## 7. Docs and diagrams

- README.md and README.es.md are mirrors: change both, same structure.
- Each module has `packages/mfe-<id>/README.md` and `be-services/svc-<id>/README.md`.
- Diagrams: edit `docs/diagrams/architecture-diagrams.md` / `sequence-diagrams.md`, then `node docs/diagrams/extract-mmd.mjs`. Archify views live in `docs/diagrams/archify/` (`.json` source + generated `.html`).
- Writing style for docs and UI copy: plain, short, concrete English; describe what something does, not marketing.

---

## 8. Git conventions

- **One commit per logical change** (each fix/feature its own commit). Subject in imperative, sentence case, no trailing period, optionally prefixed by area: `Container Apps: …`, `sandbox: …`, or plain `Group the database explorer by object type`.
- **No `Co-Authored-By` trailers or AI attribution lines in commits.** The owner doesn't want them.
- **Never push**, never force anything, never rewrite history. The owner pushes.
- Don't commit: `config.json`, `.env.docker`, `.buswatch-data/`, `AGENTS.local.md`, anything under `/prompts`, build output.
- Commit only when the change is done and verified (typecheck green).

---

## 9. Working with the owner

- **Language**: reply to the owner in **Spanish** (Colombian, informal is fine), minimal English. Code, identifiers, UI copy, commit messages and READMEs stay in **English** (except README.es.md).
- **Do only what was asked.** No drive-by refactors, no extra features. If you notice something else, mention it at the end in one line.
- **Don't operate the owner's environment unless asked**: don't start/stop/restart Function Apps, containers, Container Apps or the dev server; don't purge queues or truncate tables. When the owner says "dime qué hago" / "yo lo ejecuto", give exact steps instead of doing it. When they explicitly ask you to prepare the environment ("deja todo listo"), you may.
- **Secrets**: never ask for secret values, never print them, don't read `.env*`, `config.json`, `.buswatch-data/*` secret material or vault files unless the task requires it — and then never echo values.
- **Private material stays local**: documents, collections and data from the client projects tested with Buswatch are internal. Don't put them in tracked files or send them to external services.
- Before saying something works, check it against the running system (API call, typecheck, test). Report failures plainly.

---

## 10. Quick recipes

**Add a field to an existing backend endpoint** → DTO class (`class-validator` decorators, or the request is rejected) → service → mirror type in `packages/mfe-<id>/src/api.ts` → UI → typecheck both → README of the module if user-visible.

**Add a realtime event** → type it in `shared-sdk/src/realtime.ts` → `realtime.emit(room, 'room:event', payload)` → `useRealtimeEvent('room:event', …)` in the MFE.

**Add a hot-config field** → config interface + `defaults()` + DTO in the module's config service → handle it in `onConfigReload` → it appears in `<SettingsDialog>` automatically (the dialog builds its form from `GET /api/<id>/config` by value type); add a label/help entry in the module's `fields` prop if it needs one.

**Add a module** → follow §4 end to end, then `node scripts/gen-split.mjs`, add the row to both READMEs' module tables, create both module READMEs.

**Diagnose "my service doesn't get the message"** → `GET /api/service-bus/stats` → peek the subscription active + deadLetter (DLQ reason is in `deadLetterReason`/`deadLetterErrorDescription`) → check the consumer app is `running` in `GET /api/functions/apps` or `GET /api/container-apps` → read its logs (`/api/functions/apps/:id/logs`) → check Telemetry for exceptions by operation id.
