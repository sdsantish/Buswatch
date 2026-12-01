# azure-local · Buswatch

pnpm monorepo:
- `packages/shell`: Module Federation host, :5173.
- `packages/mfe-<id>`: one microfrontend per Azure service.
- `packages/shared-sdk`: contracts, bus, registry, tokens, UI, Vite/Tailwind presets and the realtime client.
- `be-services/`: NestJS monorepo (ESM). `api-gateway` runs on :4000 with every domain and the WebSocket Hub; `svc-<id>` are independently deployable; `shared-backend` holds `HotConfigService`, `DockerOrchestratorService` and the Hub.

`packages/` is frontend only. Read README.md and be-services/README.md for commands.

## Deployment shape

- **Local** (`pnpm dev`, `docker-compose.yml`): one backend (api-gateway, every domain) and one frontend (shell with every module bundled), plus the emulators. Don't add per-module processes or containers to the local setup.
- **Other environments** (`docker-compose.split.yml` on top of the local file): one container per `svc-*` and per microfrontend behind `buswatch-edge`, with the WebSocket Hub shared through Redis (`REDIS_URL`). After adding a module run `node scripts/gen-split.mjs` to regenerate its services and edge routes from `remotes.json`.

## Zero placebo UI

Every element must work with real data from the emulators or real client-side logic. If the emulator can't provide a metric, compute it client-side from real data or leave the element out. Verify emulator behaviour against the running emulator before designing around it (several SDK features behave differently there; see README "Emulator behaviour").

## MFE blueprint rule

Every functional module (Service Bus, Storage, Functions, Telemetry, Gateway, Vault, Postgres, Sandbox, Infra, Container Apps) is built as an independent package, never as a standalone app or a page inside the shell:

1. `packages/mfe-<id>` with its own `package.json` (`@buswatch/mfe-<id>`), `tsconfig.json` (extends `../../tsconfig.base.json`) and `vite.config.ts` = `defineConfig(defineRemoteConfig({ id: '<id>' }))` from `@buswatch/shared-sdk/vite`. That exposes `./App` on the port in `shared-sdk/remotes.json` and shares `react`, `react-dom` and `@buswatch/shared-sdk` as singletons. Copy `tailwind.config.js` and `postcss.config.js` from an existing remote.
2. `src/App.tsx` default-exports a component taking `BuswatchRemoteProps`:
   - read deep-link params with `useRemoteParams(props)` and change them with `props.navigate`;
   - publish its sub-resource with `useBreadcrumb(id, [...])`;
   - notify with `toast` from the SDK (never mount its own `<Toaster>`);
   - follow `useTrace()` to react to global correlation ids;
   - cross-navigate with `bus.emit('shell:navigate', …)`;
   - import `./index.css`, which has no `@tailwind base`.
3. `src/main.tsx` renders `<StandaloneHarness>` + `<App {...createStandaloneProps('<id>')} />` and imports `standalone.css`. Then `pnpm --filter @buswatch/mfe-<id> dev` runs it alone, and `pnpm --filter @buswatch/mfe-<id> build` produces its own deployable bundle.
4. Persist per-viewer state only under `localStorage` keys prefixed `buswatch.` (via `useStoredState`). Then workspace export/import covers it. When the state lives in the backend (Gateway, Vault, Sandbox), mirror it to `buswatch.<id>.state` after every load or change, and on `workspace:imported` with that key `PUT /api/<id>/state` to apply the import.
5. UI contract for backend-backed modules:
   - a **Settings** button that opens `<SettingsDialog base="/api/<id>" …>` (hot config, applied without restart);
   - a **Spin up** button (`<SpinUpButton service="<id>">`) shown when its emulator or container is offline;
   - `useRoom('<room>')` while mounted, and `useRealtimeEvent('config:reloaded', …)` to refetch.

   Never open a raw socket: use `getRealtime()` from the SDK.

Do not change the shell to add a module: the registry entry in `remotes.json` already makes it appear in the activity bar, palette, `pnpm dev`, `dev:focus` and `build:web`.

## Backend rule (be-services)

Each module's backend is `be-services/svc-<id>`:

1. `src/<area>/<area>.module.ts`: domain module with controllers under `@Controller('api/<id>')` and DTOs as `class-validator` classes (never interfaces: the global `ValidationPipe` uses whitelist + forbidNonWhitelisted). It is exported from `src/index.ts`.
2. `src/app.module.ts` (`SharedBackendModule` + the domain module) and `src/main.ts` (`bootstrapService(..., { port: 40xx })`). Routes that must receive the raw body (ingestion, proxies, mocks) go in `rawBodyRoutes`, exported from `src/index.ts` and also passed by `api-gateway/src/main.ts`. Register the project in `nest-cli.json` and the alias `@buswatch/svc-<id>` in `tsconfig.json`, add it to `scripts/build-all.mjs`, and import the domain module in `api-gateway/src/app.module.ts` (plus the `DOMAINS` list).
3. Configuration through a `HotConfigService<T>` subclass:
   - `defaults()` read from env;
   - `onConfigReload(next, previous)` recreates clients/pools (`previous` is undefined at startup);
   - `dispose()` closes them on shutdown;
   - expose it with `createConfigController('api/<id>', XConfigService)`.

   Never read connection settings from `process.env` elsewhere.
4. Realtime: inject `RealtimeService` and `emit(room, event, payload)`. Per-socket streams use their own `@WebSocketGateway({ cors: corsOptions })` with `<room>:<action>` events. Type every new event in `RealtimeServerEvents` / `RealtimeClientEvents` in `shared-sdk/src/realtime.ts`.
5. If the module has an emulator or container, add a preset to `svc-infra/src/infra/infra.service.ts`:
   - the containers to start;
   - an HTTP readiness URL (TCP alone lies on WSL2);
   - whether it can be created directly or needs `composeFiles[<id>]`.

   Then add the id to `InfraService` in `shared-sdk/src/backend.ts`. When readiness isn't HTTP (PostgreSQL), expose your own `POST /api/<id>/start` that returns `EnsureServiceResult` and pass it to `<SpinUpButton ensure={…}>`.
6. Docker access goes through `DockerOrchestratorService` (`containerAction`, `runDockerCli`, `client`). It falls back to the docker CLI (`docker` or `wsl -- docker`) when the API isn't reachable, which is the case here: Docker Engine runs inside WSL.
7. Container names are the docker-compose service names (`buswatch-azurite`, `buswatch-mssql`, `buswatch-servicebus`, `buswatch-postgres`, `buswatch-backend`). Use the same names in presets and config defaults.
8. A module whose browser-facing routes live outside `/api/<id>` (like `/v2/track`, `/mock`) must add them to `NATIVE` in `scripts/gen-split.mjs` so the edge routes them.

## Design system

Base `#090C10`, surfaces `#11151C`, hairline borders `rgba(255,255,255,0.08)`, accents emerald `#10B981`, amber `#F59E0B`, blue `#3B82F6`, Inter + JetBrains Mono. Use the tokens and the `.btn`, `.input`, `.label`, `.kbd`, `.icon-btn` classes from the SDK instead of new colors.
