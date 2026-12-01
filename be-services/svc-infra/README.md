# svc-infra

Docker for every module. Runs alone on :4009 and is also mounted in api-gateway.

| Route | |
| --- | --- |
| `GET /api/infra/docker` | daemon reachability, transport (`api` or `cli`), version |
| `GET /api/infra/containers` | `all: true`, with Compose stack/service, ports, health and status |
| `GET /api/infra/stats` | CPU % and memory of running containers (same formula as `docker stats`) |
| `GET /api/infra/containers/:id/logs?tail=200` | stdout and stderr demultiplexed, ANSI stripped, timestamped |
| `GET /api/infra/containers/:id/inspect` | env, networks (IP, aliases), mounts, health, command |
| `POST /api/infra/containers/:id/{start,stop,restart}` | via `DockerOrchestratorService.containerAction` |
| `POST /api/infra/ensure-service` | presets (`service-bus`, `storage`) or a custom container, with progress on the `infra` room |
| `POST /api/infra/compose-up` | `docker compose up -d` with live output |
| `GET/POST/DELETE /api/infra/config` | hot config: `dockerHost`, `composeCommand`, `wslDistro`, `probeHost`, `composeFiles` |

Reads go through dockerode first. When the API can't be reached (for example Docker inside WSL without an exposed socket), they fall back to the docker CLI (`docker` or `wsl -- docker`), which talks to the same daemon. The parsers are covered by `docker-monitor.spec.ts`.
