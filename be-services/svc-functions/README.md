# svc-functions

Backend service for Azure Functions Admin. Provides proxy and orchestration for local Azure Functions Core Tools and Docker containers.

## Services

- **FunctionsAdminService**: Proxy calls to `/admin/*` endpoints with configurable timeouts.
- **HotConfigService**: Persistent storage for Function Host configurations in `.buswatch-data/functions.config.json`.
- **DockerOrchestratorService**: Container lifecycle management (start, stop).

## Development

```bash
# Watch mode (auto-rebuild)
pnpm --filter @buswatch/be-services dev:functions

# Or as part of the gateway
pnpm --filter @buswatch/be-services dev

# Build
pnpm --filter @buswatch/be-services build:functions
```

## API

Controller: `FunctionsController` at `/api/functions`

All requests accept a body with:
- `host`: string (e.g., "localhost")
- `port`: number (e.g., 7071)
- `masterKey?`: string (optional Azure Functions master key)

**Endpoints:**

- `POST /host-status` → `{ status: 'Running' | 'Offline', version?, processUptime?, error? }`
- `POST /functions` → `AzureFunction[]`
- `POST /invoke-timer` → `{ statusCode, responseTime, body, headers }`
- `POST /invoke-http` → `{ statusCode, responseTime, body, headers }`
- `POST /start-container` → `{ success: boolean, error?: string }`
- `GET /config` → `FunctionHostConfigFile[]`
- `POST /config/add` → `FunctionHostConfigFile`
- `POST /config/update` → `{ success: true }`
- `POST /config/delete` → `{ success: true }`

## Configuration

Host configs persist at `/data/functions.config.json` (or `$BUSWATCH_DATA_DIR/functions.config.json`). No code changes needed to add or update hosts.
