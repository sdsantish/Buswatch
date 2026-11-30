# 🏗️ Buswatch Architecture

## Monorepo Structure

```
azure-local/
├── packages/
│   ├── shared-sdk/                 → Shared utilities (types, helpers)
│   ├── shell/                       → Host shell (micro-frontends container)
│   └── mfe-*/                       → 9 Micro-frontends
│       ├── mfe-service-bus
│       ├── mfe-storage
│       ├── mfe-functions
│       ├── mfe-telemetry
│       ├── mfe-gateway
│       ├── mfe-vault
│       ├── mfe-postgres
│       ├── mfe-sandbox
│       └── mfe-infra
├── services/
│   └── be-services/
│       ├── api-gateway/             → Main backend (reverse proxy + orchestration)
│       └── svc-*/                   → 9 Microservices
│           ├── svc-service-bus
│           ├── svc-storage
│           ├── svc-functions
│           ├── svc-telemetry
│           ├── svc-gateway
│           ├── svc-vault
│           ├── svc-postgres
│           ├── svc-sandbox
│           └── svc-infra
├── docker/
│   ├── Dockerfile.backend           → Multi-stage backend build
│   ├── Dockerfile.frontend          → Parametrizable MFE build
│   ├── nginx.conf                   → Frontend nginx config
│   ├── servicebus/
│   │   └── Config.json              → Service Bus topology seed
│   ├── postgres/
│   │   └── init.sql                 → PostgreSQL schema seed
│   └── start-services.sh            → Container startup orchestration
├── docker-compose.yml               → Unified orchestration (14 services)
├── docker-entrypoint.sh             → Backend initialization & auto-seed
├── .env.docker.example              → Environment template
├── package.json                     → Monorepo scripts
├── DOCKER.md                        → Docker usage guide
└── ARCHITECTURE.md                  → This file
```

---

## 🎯 Deployment Topology

### Docker Compose Network: `buswatch-net`

All containers are on a single bridge network for internal service discovery.

```
                    ┌──────────────────────────────────────┐
                    │      buswatch-net (bridge)           │
                    │   Service discovery enabled          │
                    ├──────────────────────────────────────┤
                    │                                      │
   ┌────────────────┼────────────────┐                     │
   │                │                │                     │
   ▼                ▼                ▼                     ▼
┌─────────┐    ┌──────────┐    ┌────────────┐    ┌────────────────┐
│ Azurite │    │  MSSQL   │    │ Service    │    │  PostgreSQL    │
│         │    │  (SQL    │    │  Bus       │    │                │
│ 10000   │    │  Server) │    │ Emulator   │    │  Port: 5432    │
│ 10001   │    │  for SB  │    │            │    │                │
│ 10002   │    │          │    │ AMQP: 5672 │    │ DB: buswatch   │
└─────────┘    └──────────┘    └────────────┘    │ User: buswatch │
                                                   └────────────────┘
   │                │                │                     │
   │                │                │                     │
   └────────────────┼────────────────┼─────────────────────┘
                    │                │
                    ▼
         ┌────────────────────────┐
         │ buswatch-backend       │
         │ (api-gateway)          │
         │ Port: 4000             │
         │                        │
         │ Mounts:                │
         │ - /var/run/docker.sock │
         │ - /data (volumes)      │
         └────────────────────────┘
            │          │        │
   ┌────────┴──────┬───┴──┬──┬──┴────┐
   │               │      │  │       │
   ▼               ▼      ▼  ▼       ▼
┌──────────┐  ┌────────┐ ...        (svc-* services on 4001-4009)
│ Shell    │  │ MFE-1  │
│ Port     │  │ Port   │
│ 5173     │  │ 5181   │
│          │  │        │
│ Vite Dev │  │ Nginx  │
│ Container│  │ Alpine │
└──────────┘  └────────┘

   MFE-2 through MFE-9 on ports 5182-5189
```

---

## 🔄 Service Communication

### Within Docker (`buswatch-net`)

```
MFE (5181-5189) ──HTTP──> buswatch-backend:4000 ──┐
                                                    │
     ┌──────────────────────────────────────────────┤
     │                                              │
     ├──> svc-service-bus:4001 ──┬──> Service Bus Emulator
     ├──> svc-storage:4002        ├──> Azurite
     ├──> svc-postgres:4007       ├──> PostgreSQL
     ├──> svc-vault:4006          ├──> (In-memory config)
     ├──> svc-gateway:4005        ├──> (JWT/OIDC generation)
     ├──> svc-infra:4009          └──> (Docker orchestration)
     ...

Backend ──WebSocket──> MFEs (live updates)
         ──TCP──────> Docker socket (container management)
```

### From Host Machine

```
http://localhost:5173     (Shell)
http://localhost:5181-89  (MFEs)
http://localhost:4000     (Backend API)
```

---

## 📦 Build Strategy

### Backend (`Dockerfile.backend`)

**Multi-stage build to optimize size:**

```
Stage 1: Builder
├── Base: node:24-alpine
├── Install: pnpm
├── Compile: ALL services (api-gateway + svc-*)
└── Output: dist/ (compiled code)

Stage 2: Production
├── Base: node:24-alpine
├── Copy: dist/ from builder
├── Copy: node_modules from builder
├── Add: docker-entrypoint.sh
├── Add: docker socket support
└── Run: docker-entrypoint.sh
   └── Auto-seed configs on first run
   └── Start api-gateway
```

**Result:** ~500 MB per image (vs 1-2 GB individual services)

### Frontend (`Dockerfile.frontend`)

**Parametrizable build for any MFE:**

```
ARG APP_NAME (default: shell)

Stage 1: Builder
├── Base: node:24-alpine
├── Build: shared-sdk + @buswatch/${APP_NAME}
├── Vite compile to dist/
└── Output: dist/

Stage 2: Production
├── Base: nginx:alpine (~15 MB)
├── Copy: dist/ from builder
├── Add: nginx.conf (CORS enabled)
└── Serve: dist/ on :80
```

**Result:** ~15 MB per image + build layers

**Usage:**
```bash
docker build --build-arg APP_NAME=mfe-vault \
  -f docker/Dockerfile.frontend \
  -t buswatch/mfe-vault:latest .
```

---

## 🌱 Auto-Seeding Strategy

**File: `docker-entrypoint.sh`**

Runs on **backend container startup** (first run only):

1. Check for `/data/initialized.flag`
2. If missing (first run):
   - Create `.buswatch-data/` directory
   - Generate 8 JSON config files:
     - `gateway.config.json` — API Gateway routes, JWT keys
     - `vault.config.json` — Secrets, feature flags
     - `postgres.config.json` — DB connections
     - `servicebus.config.json` — Topics, queues
     - `infra.config.json` — Docker orchestrator config
     - `sandbox.config.json` — Mock scenarios
     - `functions.config.json` — Function Apps registry
     - `telemetry.config.json` — Ring buffer size
   - Write `/data/initialized.flag`
3. Start api-gateway

**Persistence:**
- Configs live in `buswatch-data` volume
- Survive container restarts
- Can be edited without rebuilding images
- Changes take effect on API restart

---

## 💾 Volumes

| Volume | Mount | Persistence | Purpose |
|--------|-------|-------------|---------|
| `buswatch-data` | `/data` | ✅ Persistent | Config files (.buswatch-data/) |
| `postgres-data` | `/var/lib/postgresql/data` | ✅ Persistent | PostgreSQL database |
| `azurite-data` | `/data` (Azurite) | ✅ Persistent | Blob/Queue/Table storage |
| `mssql-data` | `/var/opt/mssql` | ✅ Persistent | SQL Server data |

**Cleanup:**
```bash
pnpm docker:clean    # Remove all volumes
docker compose down -v  # Manual removal
```

---

## 🏥 Health Checks

Every service has a configured health check:

```yaml
healthcheck:
  test: ["CMD", "curl", "-f", "http://localhost:PORT/health"]
  interval: 10s
  timeout: 5s
  retries: 3
  start_period: 30s
```

**Benefits:**
- Docker knows when services are ready
- Backend waits for emulators before starting
- Failed containers restart automatically
- Visible in `docker compose ps`

**Check Status:**
```bash
pnpm docker:ps

# Output:
# buswatch-backend        "node ..."      Up (healthy)
# buswatch-postgres       "docker-ent..." Up (healthy)
# buswatch-mfe-vault      "nginx ..."     Up (healthy)
```

---

## 🎮 Deployment Modes

### Mode 1: Full Stack (Default)

```bash
docker compose up -d --build
```

**What runs:**
- 4 Emulators (Azurite, SQL, Service Bus, PostgreSQL)
- Backend + 9 Microservices
- Shell + 9 MFEs (Nginx)

**Network**: Public (from host: `localhost:PORT`)

**Use case**: E2E testing, demos, CI/CD validation

---

### Mode 2: Infra Only (Local Dev)

```bash
docker compose --profile infra-only up -d
```

**What runs:**
- 4 Emulators only

**Benefits:**
- Fast startup (~30 seconds)
- Backend + frontend run on host with hot-reload
- Perfect for active development

**Local dev workflow:**
```bash
# Terminal 1
pnpm docker:infra

# Terminal 2
pnpm dev:api         # Backend on http://localhost:4000
pnpm dev:web         # Frontends on http://localhost:5173+
```

---

### Mode 3: Microservices (Explicit)

```bash
docker compose --profile microservices up -d
```

**What runs:**
- 4 Emulators
- Backend (api-gateway on 4000)
- 9 Explicit microservices (svc-* on 4001-4009)

**Use case:**
- Testing inter-service communication
- Load balancing / service mesh validation
- Production-like topology

---

## 🔐 Secrets & Configuration

### Environment Variables

**File**: `.env.docker` (auto-generated from template)

```env
# Emulators
MSSQL_SA_PASSWORD=BusWatchLocal_123!
POSTGRES_PASSWORD=buswatch
AZURITE_ACCOUNTS=devstoreaccount1:key1
SERVICE_BUS_SAS_KEY=SasKeyValue_123

# Backend
NODE_ENV=development
LOG_LEVEL=debug
DOCKER_SOCKET=/var/run/docker.sock

# Features
ENABLE_DOCKER_ORCHESTRATOR=true
ENABLE_SANDBOX=true
```

### Loaded Into Containers

**docker-compose.yml**:
```yaml
services:
  buswatch-backend:
    env_file: .env.docker
    environment:
      DATABASE_URL: postgresql://buswatch:${POSTGRES_PASSWORD}@buswatch-postgres:5432/buswatch
```

---

## 🚀 Startup Sequence

**Timeline:**

```
T=0s   │ docker compose up -d
       │
       ├─ Build Dockerfile.backend (compile all svc-*)
       ├─ Build Dockerfile.frontend × 10 (compile MFEs)
       │
T=30s  │ Containers starting
       │
       ├─ Azurite (10000) → Healthy ✓
       ├─ SQL Server (internal) → Healthy ✓
       │
T=60s  │ Service Bus ready (depends on SQL)
       │
T=90s  │ PostgreSQL → Healthy ✓
       │
T=120s │ Backend waits for emulators → Healthy ✓
       │ → Runs docker-entrypoint.sh
       │   - Checks /data/initialized.flag
       │   - Seeds configs (first run only)
       │   - Starts api-gateway:4000
       │
T=150s │ MFEs ready
       │ → Can load http://localhost:5173
       │
T=180s │ Full stack ready ✓
```

**Manual check:**
```bash
# Wait for backend
curl -f http://localhost:4000/api/health

# Check all services
docker compose ps
```

---

## 📊 Resource Usage

**Typical Docker desktop stats:**

| Component | CPU | Memory |
|-----------|-----|--------|
| Azurite | ~5% | 50 MB |
| SQL Server | ~2% | 200 MB |
| Service Bus | ~1% | 100 MB |
| PostgreSQL | ~1% | 150 MB |
| Backend | ~10% | 300 MB |
| Shell + MFEs (9) | ~5% | 400 MB |
| **Total** | **~24%** | **~1.2 GB** |

**Min. requirements:**
- 4 GB RAM (Docker desktop)
- 2 CPU cores
- 5 GB disk space

---

## 🔄 Development Workflow

### Scenario 1: Backend Change

```bash
# 1. Edit services/be-services/svc-vault/src/...
# 2. Rebuild image
pnpm docker:up  # or: docker compose up -d --build

# 3. Backend restarts with new code
docker compose logs -f buswatch-backend

# 4. Test
curl http://localhost:4000/api/vault/secrets
```

### Scenario 2: Frontend Change (Hot-Reload)

```bash
# 1. Use infra-only mode + local dev
pnpm docker:infra

# Terminal 2
pnpm dev:web

# 2. Edit packages/mfe-vault/src/...
# 3. Vite auto-reloads
# 4. Test on http://localhost:5186

# When ready to deploy:
pnpm docker:up  # Rebuild frontend images
```

### Scenario 3: Config Change (Hot-Config)

```bash
# 1. API is running
# 2. POST to /api/vault/config to update runtime config
curl -X POST http://localhost:4000/api/vault/config \
  -H "Content-Type: application/json" \
  -d '{"secret": "new-value"}'

# 3. Config persists in buswatch-data/vault.config.json
# 4. No container restart needed
```

---

## 🔗 Key Files Reference

| File | Purpose | Lines |
|------|---------|-------|
| [docker-compose.yml](./docker-compose.yml) | Service orchestration | 430 |
| [docker/Dockerfile.backend](./docker/Dockerfile.backend) | Backend multistage | 60 |
| [docker/Dockerfile.frontend](./docker/Dockerfile.frontend) | MFE parametrizable | 40 |
| [docker-entrypoint.sh](./docker-entrypoint.sh) | Auto-seed & startup | 140 |
| [.env.docker.example](./.env.docker.example) | Environment template | 60 |
| [docker/nginx.conf](./docker/nginx.conf) | Frontend HTTP config | 30 |

---

## 📚 Learning Resources

- [Docker Compose Docs](https://docs.docker.com/compose/)
- [Multi-stage Builds](https://docs.docker.com/build/building/multi-stage/)
- [Health Checks](https://docs.docker.com/engine/reference/builder/#healthcheck)
- [Networking](https://docs.docker.com/engine/tutorials/networkingcontainers/)

---

## ✅ Checklist

Before deploying:

- [ ] `docker` and `docker compose` installed
- [ ] `.env.docker` created from `.env.docker.example`
- [ ] Free disk space: ~5 GB
- [ ] Available RAM: ~4 GB
- [ ] Available CPU: 2+ cores

Starting deployment:

- [ ] Run `pnpm docker:up`
- [ ] Wait for all services to be `healthy`
- [ ] Test `http://localhost:5173`
- [ ] Check logs: `pnpm docker:logs`
- [ ] Verify backend: `curl http://localhost:4000/api/health`

---

**Last Updated:** 2024
**Version:** 1.0
