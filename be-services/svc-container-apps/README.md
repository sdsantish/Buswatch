# svc-container-apps

Azure Container Apps on the local Docker engine. Runs alone on :4010 and is also mounted in api-gateway.

- **Environments** are bridge networks named `buswatch-aca-<env>`. Every replica gets the app name as a network alias, so apps reach each other at `http://<app>:<targetPort>`.
- **Local project** (`source: project`), the same idea as local Function Apps. `POST detect { path }` reports:
  - the project type (Quarkus, Spring Boot, Maven, Node or plain Docker) and the pom's Java release;
  - every Dockerfile in the repo, plus generated options (`@buswatch/quarkus-jvm`, `@buswatch/java-jar`, which need no GraalVM and are written to `.buswatch-data/container-apps/<app>`, never into the repo), with the right pre-build (`.\mvnw.cmd package [-Dnative] -DskipTests`);
  - the port (`EXPOSE` or `quarkus.http.port`), the env files (`pipelines/config/*.env`, `.env*`) and a JDK installed on this machine that meets the pom's release.

  The env file (`local.env` first, then `dev.env`) and the `.secrets` file with the same name are read on every deploy, as the pipeline pairs them. Values that are Key Vault references (`https://<vault>.vault.azure.net/secrets/<name>[/<version>]` or `@Microsoft.KeyVault(...)`) are resolved by name from Buswatch Key Vault, as Azure Container Apps resolves keyvaultref secrets. On deploy the pre-build runs on the host with that JDK (`JAVA_HOME` + `PATH`) and streams its output, then `docker build` runs with the project as context. The chosen env file is re-read on every deploy, and the variables defined in the portal win over it. Deleting the app also removes its `buswatch-aca/<app>:*` images.
- **Like Azure Container Apps**, every replica gets `IDENTITY_ENDPOINT` / `IDENTITY_HEADER` (Buswatch's managed identity endpoint at `host.docker.internal`) and resolves `host.docker.internal` to the host, where the emulators are published.
- **Revisions** (`<app>--rev001`, `--rev002`, …) are created by every deploy, in single revision mode:
  1. The image comes from `docker image inspect`, or is pulled, or is built from a local Dockerfile (`buswatch-aca/<app>:revNNN`). Progress is streamed as `container-apps:deploy`.
  2. The new revision starts its replicas, which must stay up for 5 s without Docker restarting them (a crash loop fails the revision).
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
- **Hot config**: `upstreamHost`, `ingressPortStart`, `maxReplicas`, `startTimeoutMs`, `vaultUrl`, `identityUrl`, `replicaIdentityEndpoint`.

Docker always runs through the CLI (`docker`, or `wsl --exec docker`, without a Linux shell, so values with `;`, `# svc-container-apps

Azure Container Apps on the local Docker engine. Runs alone on :4010 and is also mounted in api-gateway.

- **Environments** are bridge networks named `buswatch-aca-<env>`. Every replica gets the app name as a network alias, so apps reach each other at `http://<app>:<targetPort>`.
- **Local project** (`source: project`), the same idea as local Function Apps. `POST detect { path }` reports:
  - the project type (Quarkus, Spring Boot, Maven, Node or plain Docker) and the pom's Java release;
  - every Dockerfile in the repo, plus generated options (`@buswatch/quarkus-jvm`, `@buswatch/java-jar`, which need no GraalVM and are written to `.buswatch-data/container-apps/<app>`, never into the repo), with the right pre-build (`.\mvnw.cmd package [-Dnative] -DskipTests`);
  - the port (`EXPOSE` or `quarkus.http.port`), the env files (`pipelines/config/*.env`, `.env*`) and a JDK installed on this machine that meets the pom's release.

  On deploy the pre-build runs on the host with that JDK (`JAVA_HOME` + `PATH`) and streams its output, then `docker build` runs with the project as context. The chosen env file is re-read on every deploy, and the variables defined in the portal win over it. Deleting the app also removes its `buswatch-aca/<app>:*` images.
- **Like Azure Container Apps**, every replica gets `IDENTITY_ENDPOINT` / `IDENTITY_HEADER` (Buswatch's managed identity endpoint at `host.docker.internal`) and resolves `host.docker.internal` to the host, where the emulators are published.
- **Revisions** (`<app>--rev001`, `--rev002`, …) are created by every deploy, in single revision mode:
  1. The image comes from `docker image inspect`, or is pulled, or is built from a local Dockerfile (`buswatch-aca/<app>:revNNN`). Progress is streamed as `container-apps:deploy`.
  2. The new revision starts its replicas, which must stay up for 5 s without Docker restarting them (a crash loop fails the revision).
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
- **Hot config**: `upstreamHost`, `ingressPortStart`, `maxReplicas`, `startTimeoutMs`, `vaultUrl`, `identityUrl`, `replicaIdentityEndpoint`.

 or `&` are passed as-is), so it works even when Windows can't reach the Docker API. Definitions are stored in `.buswatch-data/container-apps-state.config.json`; the containers' labels are the runtime truth.
