# @buswatch/mfe-infra

Local Docker monitor. Port 5189, route `/infra`.

- **Summary**: daemon status and version, how it is reached (the dockerode API, or the docker CLI when the API can't be reached, for example Docker inside WSL), running/total containers, and the CPU and RAM used by the running ones.
- **Stacks**: grouped by the `com.docker.compose.project` label (plus "Standalone"), with an All/Running/Stopped filter.
- **Containers**: state dot (running, exited, restarting, unhealthy), image, `docker ps` status, published ports (click opens `http://localhost:<port>`, Alt+click copies), and CPU and RAM bars from `docker stats`. Hover actions: start, stop, restart. Search matches name, image or port. Auto-refresh every 5 s.
- **Live logs**: the last 500 lines with ANSI codes removed, a text filter, ERROR/WARN coloring, auto-tail (every 2 s), optional timestamps and copy.
- **Env & network**: health with the last probe output, networks with IP and DNS aliases, environment variables (values that look sensitive stay masked until revealed) and mounts.
- Refreshes when any module starts a container (`infra:container`, `infra:ensure`). Settings edit the Docker host, CLI/WSL options and the compose files.
- Deep link: `/infra?stack=buswatch&container=buswatch-postgres&tab=env&q=5432`.
