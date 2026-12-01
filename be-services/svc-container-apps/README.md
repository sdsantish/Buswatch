# svc-container-apps

Azure Container Apps on the local Docker engine. Runs alone on :4010 and is also mounted in api-gateway.

- **Environments** are bridge networks named `buswatch-aca-<env>`. Every replica gets the app name as a network alias, so apps reach each other at `http://<app>:<targetPort>`.
- **Revisions** (`<app>--rev001`, `--rev002`, …) are created by every deploy, in single revision mode:
  1. The image comes from `docker image inspect`, or is pulled, or is built from a local Dockerfile (`buswatch-aca/<app>:revNNN`). Progress is streamed as `container-apps:deploy`.
  2. The new revision starts its replicas.
  3. The previous revision's containers are removed.
  - If the new revision fails, the running revision keeps serving and the failed revision's containers are removed.
  - `activate` runs an earlier revision again (rollback).
- **Scale** from 0 to `maxReplicas`. Replicas are named `<revision>-<n>`, carry `buswatch.aca.*` labels and use `--restart unless-stopped`. Memory and CPU limits map to `--memory` and `--cpus`.
- **Ingress**:
  - External: an HTTP and WebSocket listener on `localhost:<hostPort>` that load-balances round-robin across the replicas' loopback ports. Its port is auto-assigned from `ingressPortStart` when not set. With 0 replicas it answers 503.
  - Internal: only inside the environment network.
- **Secrets**: an env var with `secretRef` is resolved from Key Vault (`<vaultUrl>/kv/secrets/<name>`) when the replicas start.
- **Logs**: `container-apps:follow` / `container-apps:unfollow` over the Hub. The backend runs `docker logs --follow` per socket and sends the lines as `container-apps:log`; stderr lines are marked.
- **HTTP API**: `/api/container-apps`:
  - `GET` (environments and apps with live status), `GET status`.
  - `POST|DELETE environments`.
  - `POST apps`, `GET|DELETE apps/:name`, `POST apps/:name/revisions`, `POST apps/:name/revisions/:rev/activate`, `POST apps/:name/scale`, `POST apps/:name/restart`.
  - `GET images`, `GET secrets`, `GET|PUT state` (workspace).
- **Hot config**: `upstreamHost`, `ingressPortStart`, `maxReplicas`, `startTimeoutMs`, `vaultUrl`.

Docker always runs through the CLI (`docker`, or `wsl -- docker`), so it works even when Windows can't reach the Docker API. Definitions are stored in `.buswatch-data/container-apps-state.config.json`; the containers' labels are the runtime truth.
