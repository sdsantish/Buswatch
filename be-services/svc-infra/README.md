# @buswatch/svc-infra

**Docker & Infrastructure Health** - NestJS backend service for local container orchestration and monitoring.

## Features

- **Docker Integration**: Connects to local Docker daemon (auto-detects Windows vs Linux/Mac socket)
- **Hot Configuration**: Persistent JSON config for Docker socket path and docker-compose file paths
- **Container Management**:
  - List containers grouped by Compose Stack
  - Real-time CPU/memory metrics calculation
  - Container lifecycle actions (start, stop, restart)
  - Log streaming with ANSI code cleanup
  - Environment variables and network inspection
- **Docker Orchestration**:
  - `ensureContainerRunning()`: Idempotent container start (create if needed)
  - `composeUp()`: Compose stack orchestration stub
  - `stopContainer()` / `restartContainer()`
- **WebSocket Events**: Real-time event streaming via `room: 'infra'`

## Architecture

```
be-services/svc-infra/
├── src/
│   ├── infra.controller.ts           # REST endpoints
│   ├── infra.module.ts               # NestJS module definition
│   ├── app.module.ts                 # App-level module
│   ├── main.ts                       # Bootstrap with shared backend
│   └── services/
│       ├── infra-admin.service.ts    # Data processing & aggregation
│       ├── docker-orchestrator.service.ts  # Dockerode wrapper
│       ├── hot-config.service.ts     # Persistent config storage
│       └── infra.types.ts            # TypeScript interfaces
├── package.json                      # Dependencies: dockerode, @nestjs/*
├── tsconfig.app.json                 # TypeScript config
└── README.md
```

## Development

```bash
# From monorepo root
cd be-services

# Start API Gateway (includes all services)
pnpm dev

# Or start svc-infra standalone
pnpm dev:infra

# Type check
pnpm typecheck

# Build all services
pnpm build
```

## Configuration

### Hot Config (`.buswatch-data/infra.config.json`)

```json
{
  "dockerSocket": "/var/run/docker.sock",
  "composeFilePaths": [
    { "filePath": "/home/user/docker-compose.yml", "label": "Local Dev" }
  ]
}
```

**Environment Variables:**
- `BUSWATCH_DATA_DIR`: Config storage directory (default: `.buswatch-data/`)

## REST API

### Status
```
GET /api/infra/status
→ { "connected": true } | { "connected": false, "error": "..." }
```

### Containers
```
GET /api/infra/containers
→ DockerContainerInfo[]

{
  "id": "a1b2c3d",
  "name": "my-service",
  "image": "node:20",
  "state": "running",
  "uptime": "2h 15m 30s",
  "ports": [{ "host": 8080, "container": 3000, "protocol": "tcp" }],
  "compose_project": "app-stack",
  "labels": { "com.docker.compose.project": "app-stack" }
}
```

### Container Stats
```
GET /api/infra/containers/:id/stats
→ ContainerStatsInfo

{
  "cpu_percent": 12.5,
  "memory_usage": 536870912,
  "memory_limit": 2147483648,
  "memory_percent": 25.0
}
```

### Container Logs
```
GET /api/infra/containers/:id/logs
→ { "logs": "output from container..." }
```

### Container Inspect
```
GET /api/infra/containers/:id/inspect
→ {
  "env": { "NODE_ENV": "production", "PORT": "3000" },
  "networks": {
    "bridge": { "ip_address": "172.17.0.2", "aliases": [] }
  },
  "mounts": [
    { "source": "/host/path", "destination": "/container/path", "mode": "rw" }
  ]
}
```

### Container Actions
```
POST /api/infra/containers/:id/start
POST /api/infra/containers/:id/stop
POST /api/infra/containers/:id/restart
→ { "success": true }
```

### Docker Compose
```
POST /api/infra/compose-up
{
  "filePath": "/path/to/docker-compose.yml",
  "serviceName": "optional-service-name"
}
→ { "success": true }
```

### Ensure Service (Idempotent)
```
POST /api/infra/ensure-service
{
  "id": "my-service",
  "image": "node:20",
  "name": "my-service",
  "ports": { "3000/tcp": 8080 },
  "env": { "NODE_ENV": "production" },
  "mounts": [{ "source": "/host", "target": "/container" }]
}
→ { "success": true }
```

### Configuration
```
GET /api/infra/config
→ FunctionHostConfig

PUT /api/infra/config
{ "dockerSocket": "...", "composeFilePaths": [...] }
→ FunctionHostConfig
```

## WebSocket Events (room: 'infra')

Events published via `@buswatch/shared-backend` realtime service:

```
event: 'container:state-changed'
{ containerId, newState, timestamp }

event: 'container:stats-update'
{ containerId, cpu_percent, memory_percent, timestamp }

event: 'image:pull-progress'
{ image, status, progress, timestamp }

event: 'compose:up-progress'
{ filePath, status, message, timestamp }
```

## Metrics Calculation

**CPU Percent:**
```
(cpuDelta / systemDelta) × onlineCPUs × 100
```

**Memory Percent:**
```
(memoryUsage / memoryLimit) × 100
```

## Cross-Platform Support

Automatically detects and connects to:
- **Windows**: `//./pipe/docker_engine` (Docker Desktop named pipe)
- **Linux/Mac**: `/var/run/docker.sock` (Unix socket)

## Dependencies

- `dockerode`: Docker daemon interaction
- `@nestjs/common`, `@nestjs/core`: NestJS framework
- `@buswatch/shared-backend`: Realtime WebSocket, shared utilities
- `reflect-metadata`: Decorator support
- `rxjs`: Reactive streams

## Performance Notes

- Stats fetching: 2000ms timeout per request
- Log lines: Last 200 lines max
- Containers list: Streams all (paginate if >1000 containers)
- Memory per container inspect: ~2KB for typical env + mounts
