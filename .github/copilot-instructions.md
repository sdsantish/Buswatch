# Copilot instructions · Buswatch (azure-local)

The complete guide is [AGENTS.md](../AGENTS.md) at the repository root. Read it before multi-file changes. If `AGENTS.local.md` exists (git-ignored), read it too. This file is the condensed version for completions and chat.

## What this is

Buswatch is a local console for the Azure emulators. Official emulators in Docker: Service Bus + SQL Server, Azurite, PostgreSQL, MySQL. Emulated in the backend: Entra ID, APIM, Key Vault / App Configuration, Application Insights + OTLP, API mocks, RBAC proxies. It also runs local Function Apps (Core Tools) and Container Apps (Docker replicas). pnpm monorepo, Node ≥ 22, ESM.

- `packages/` is frontend only: `shell` (host :5173), `mfe-<id>` (one Module Federation remote per module, 5181–5190), `shared-sdk` (contracts, `remotes.json` registry, `apiFetch`, realtime client, hooks, UI, Vite presets).
- `be-services/` is a NestJS 12 monorepo: `api-gateway` (:4000, every domain + WebSocket Hub), `svc-<id>` (one domain per module, :4001–4010), `shared-backend` (`HotConfigService`, `DockerOrchestratorService`, `RealtimeService`, `bootstrapService`).
- Modules: service-bus, storage, functions, telemetry, gateway, vault, postgres ("Databases": PostgreSQL / SQL Server / MySQL), sandbox, infra, container-apps.

## Rules that code must follow

- **Zero placebo UI**: every element works with real emulator data or real client logic. No fake data or dead buttons.
- **Frontend module**: `vite.config.ts` = `defineConfig(defineRemoteConfig({ id }))`; `App.tsx` default-exports a component taking `BuswatchRemoteProps`. Use `useRemoteParams`/`props.navigate` (state in the URL), `useBreadcrumb`, SDK `toast` (never its own Toaster), `useTrace`, and `bus.emit('shell:navigate')`. HTTP only via `apiFetch`; realtime only via `getRealtime()`, `useRoom` and `useRealtimeEvent`. Persisted state goes in `localStorage` keys prefixed `buswatch.` (`useStoredState`). Backend types are mirrored in `src/api.ts`. Never edit the shell to add a module; `remotes.json` registers it.
- **Backend module**: controllers under `@Controller('api/<id>')`. DTOs are `class-validator` **classes**, because the ValidationPipe whitelists and rejects unknown fields. Config only through a `HotConfigService<T>` subclass (`defaults()`, `onConfigReload()`, `dispose()`); never read `process.env` elsewhere. Realtime via `RealtimeService.emit(room, event, payload)`, with every event typed in `shared-sdk/src/realtime.ts`. Docker only via `DockerOrchestratorService`: Docker runs inside WSL, so the CLI fallback is the real path. Readiness checks are HTTP, never TCP.
- **svc-postgres drivers**: implement new capabilities in all three engines (`drivers/postgres|sqlserver|mysql.driver.ts`) and mirror the shape in `packages/mfe-postgres/src/api.ts`.
- **Design system**: base `#090C10`, surfaces `#11151C`, borders `rgba(255,255,255,0.08)`, accents emerald `#10B981`, amber `#F59E0B`, blue `#3B82F6`, Inter + JetBrains Mono. Use the SDK classes `.btn`, `.input`, `.label`, `.kbd`, `.icon-btn` and lucide icons. Add no new colors or UI libraries.

## Commands

`pnpm dev` (everything) · `pnpm run typecheck` · `pnpm --filter @buswatch/be-services test` · `pnpm --filter @buswatch/mfe-<id> dev`. Don't use `npx tsc` from the root.

## Conventions

- Reply to the owner in Spanish. Code, UI copy, commits and README.md stay in English. README.es.md mirrors README.md.
- One commit per logical change, imperative subject, no AI co-author trailers. Never push.
- The backend runs in watch mode. Editing `be-services/` restarts it and stops local Function Apps. Tell the owner which apps to restart; don't do it unless asked.
- Never commit `config.json`, `.env.docker`, `.buswatch-data/` or `AGENTS.local.md`. Never print secrets.
