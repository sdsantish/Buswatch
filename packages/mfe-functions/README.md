# @buswatch/mfe-functions

Remote for local Azure Functions hosts (Core Tools `func start`, `mvn azure-functions:run` or a container). Port 5183, route `/functions`.

- **Hosts**: saved in `buswatch.functions.hosts` (exported with the workspace) and polled through `/admin/host/status` every `statusPollMs`. A host with a Docker container name gets a **Start** button when it is offline.
- **Functions**: one card per function from `/admin/functions`, with the trigger detail (cron, queue/topic, blob path, route). Service Bus triggers open the queue or subscription in Service Bus; blob triggers open the container in Storage.
- **Run**: HTTP functions are called with any method, path, headers and body. Other triggers run through `POST /admin/functions/{name}` (Timer: "Trigger now"). The response inspector shows status, time, size, headers and body. The session history keeps the last 100 calls.
- When a global trace is active, HTTP calls can send it as `x-correlation-id`.
- Deep link: `/functions?host=<id>&fn=<name>`.

```bash
pnpm --filter @buswatch/mfe-functions dev     # standalone, proxies /api to BACKEND_URL (default :4000)
pnpm --filter @buswatch/mfe-functions build
```

Backend: `be-services/svc-functions` (`/api/functions/*`).
