# @buswatch/mfe-functions

Remote for local Azure Functions hosts (Core Tools `func start`, `mvn azure-functions:run` or a container). Port 5183, route `/functions`.

- **Local apps**: paste the folder of a Function App and Buswatch detects its type (Java/Maven, Node, .NET, Python), builds it when needed (`mvn package azure-functions:package -DskipTests`; `npm install` and `npm run build` in Node), runs `func start` on its own port and shows its real state:
  - building, starting, running (once `/admin/host/status` answers), crashed (with the exit code) or stopped;
  - the live log, with a filter and copy;
  - Start, Build & start, Restart and Stop (which kills the whole process tree).

  A running app works like any host: function list, Trigger now and the HTTP runner. This needs the backend running on your machine (`pnpm dev`).
- **Variables** (per local app): the app's effective environment, each variable with its source. From lowest to highest precedence:
  1. Buswatch defaults (`FUNCTIONS_WORKER_RUNTIME`, `AzureWebJobsStorage=UseDevelopmentStorage=true`).
  2. Managed identity and local CA (`IDENTITY_ENDPOINT`, `IDENTITY_HEADER`, `JAVA_TOOL_OPTIONS` / `NODE_EXTRA_CA_CERTS`).
  3. The project's `local.settings.json`.
  4. **Overrides** set here, which win over everything and never modify the file.

  Any value can be an App Service Key Vault reference (`@Microsoft.KeyVault(SecretName=x)` or `(SecretUri=…/secrets/x)`). It is resolved from Key Vault when the app starts, and the key button picks one from the list. **Paste .env** adds overrides in bulk. Values of keys that look sensitive are hidden until **Show values**. **Save & restart** applies the change to a running app.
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
