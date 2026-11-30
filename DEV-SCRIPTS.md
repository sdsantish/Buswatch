# 🚀 Buswatch - Unified 2-Process Local Development

## TL;DR

**Before:**
```bash
# Had to run 10+ processes:
pnpm dev:api          # Terminal 1-10: Backend services individually
pnpm dev:web          # Terminal 2-10: MFEs individually
# Total: 25+ processes running simultaneously ❌
```

**Now:**
```bash
# Just run:
pnpm dev              # 2 processes: Backend (4000) + Frontend (5173) ✅
```

---

## Development Scripts Summary

### 🎯 Daily Development (Most Used)

| Command | Launches | Use |
|---------|----------|-----|
| **`pnpm dev`** | Backend (4000) + Frontend (5173) | **Default: 90% of time** |
| `pnpm dev:back` | Backend only (4000) | Debug backend in isolation |
| `pnpm dev:front` | Frontend only (5173) | Debug frontend in isolation |
| `pnpm dev:infra` | 4 Emulators (Docker) | Setup databases/brokers |
| `pnpm dev:docker` | Emulators + 2 processes | Full local stack |

### 🧪 Specialized Development

| Command | Launches | Use |
|---------|----------|-----|
| `pnpm dev:federated` | Shell (5173) + 9 MFEs (5181-5189) | Test Module Federation |
| `pnpm dev:all` | Everything in parallel | Full monorepo (not recommended) |
| `pnpm dev:focus` | Specific package | Focus mode for one package |

### 🏗️ Building

| Command | Builds | Use |
|---------|--------|-----|
| `pnpm build` | Entire monorepo | Full build |
| `pnpm build:web` | Shell + MFEs | For static hosting |
| `pnpm build:mfe` | All MFEs only | For federated deployment |

### 🐳 Docker

| Command | Does | Use |
|---------|------|-----|
| `pnpm docker:up` | 14 services | Production-like Docker stack |
| `pnpm docker:infra` | 4 emulators | Infra only (use with `pnpm dev`) |
| `pnpm docker:down` | Stop services | Stop Docker (keep data) |
| `pnpm docker:clean` | Stop + remove | Full cleanup (remove volumes) |
| `pnpm docker:ps` | Show status | See service status |
| `pnpm docker:logs` | Show logs | Backend logs live |

---

## Architecture (Unified Mode)

### What You Get with `pnpm dev`

```
http://localhost:5173
├─ Home (Shell)
├─ /service-bus          ← loaded from @buswatch/mfe-service-bus
├─ /vault                ← loaded from @buswatch/mfe-vault
├─ /postgres             ← loaded from @buswatch/mfe-postgres
└─ ... (all 9 MFEs)      ← loaded as internal modules

http://localhost:4000/api
├─ /service-bus          ← api-gateway calls internal svc-service-bus module
├─ /vault                ← api-gateway calls internal svc-vault module
├─ /postgres             ← api-gateway calls internal svc-postgres module
└─ ... (all 9 services)  ← all running in one process
```

**Benefits:**
- ✅ Single Vite server (no ports 5181-5189)
- ✅ Single NestJS process (all services unified)
- ✅ Instant hot-reload
- ✅ Lower resource usage (~800 MB)
- ✅ Faster startup (~10 seconds)

---

## Common Workflows

### Workflow 1: Pure Frontend Development

```bash
# Terminal 1
pnpm dev:front

# Start editing:
# packages/shell/src/...
# packages/mfe-vault/src/...
# Hot-reload on save ⚡
```

### Workflow 2: Pure Backend Development

```bash
# Terminal 1
pnpm dev:back

# Start editing:
# be-services/svc-vault/src/...
# be-services/svc-postgres/src/...
# Hot-reload on save ⚡
```

### Workflow 3: Full Stack (Recommended)

```bash
# Terminal 1
pnpm dev

# Edit anything:
# - Frontend (packages/mfe-*/)
# - Backend (be-services/svc-*/)
# Both hot-reload simultaneously ⚡
```

### Workflow 4: Full Stack + Databases

```bash
# Terminal 1
pnpm dev:infra

# Terminal 2
pnpm dev

# Now you have:
# - PostgreSQL (5432)
# - Service Bus (5672)
# - Azurite (10000-10002)
# - Backend (4000)
# - Frontend (5173)
# Full development environment ready! 🎉
```

### Workflow 5: Testing Module Federation

```bash
# When you need to test federated module loading:
pnpm dev:federated

# Now MFEs are on separate ports:
# - Shell: 5173
# - mfe-service-bus: 5181
# - mfe-vault: 5186
# - ... all 9 MFEs on 5181-5189
```

---

## Performance Comparison

### Unified Mode (`pnpm dev`)

```
Processes:        2 (backend + frontend)
Memory:           ~800 MB
CPU (idle):       15-20%
Startup:          10 seconds
Ports:            4000, 5173
Recompile:        Instant (hot-reload)
⭐ Recommended for 90% of work
```

### Federated Mode (`pnpm dev:federated`)

```
Processes:        10+ (1 shell + 9 MFEs + backend)
Memory:           ~1.5 GB
CPU (idle):       30-40%
Startup:          20 seconds
Ports:            4000, 5173, 5181-5189
Recompile:        Per-MFE hot-reload
📌 Use when testing Module Federation
```

### Full Monorepo Mode (`pnpm dev:all`)

```
Processes:        25+ (everything)
Memory:           ~3+ GB
CPU (idle):       50%+
Startup:          30+ seconds
Ports:            25+
Recompile:        Shared compilation
❌ Not recommended for daily work
```

---

## Troubleshooting

### Both processes exit on error

**Problem:** `pnpm dev` kills both if one crashes

**Solution:** Use separate terminals:
```bash
# Terminal 1
pnpm dev:back

# Terminal 2
pnpm dev:front
```

---

### Hot-reload not working

**Problem:** Changes don't reflect automatically

**Solution:** Check which script you're using:
```bash
# If backend not reloading:
pnpm dev:back --inspect     # With debug info

# If frontend not reloading:
pnpm dev:front --debug      # With debug info
```

---

### Can't connect to database

**Problem:** Backend can't reach PostgreSQL

**Solution:** Start infrastructure first:
```bash
pnpm dev:infra              # Terminal 1
pnpm dev                    # Terminal 2 (after infra ready)
```

---

### Port already in use

**Problem:** `Port 5173 is already in use`

**Solution:** Kill the existing process:
```bash
# Find process using port 5173
lsof -i :5173              # Mac/Linux
netstat -ano | findstr :5173  # Windows

# Kill it
kill -9 <PID>              # Mac/Linux
taskkill /PID <PID> /F     # Windows

# Retry
pnpm dev
```

---

### Backend can't find service module

**Problem:** `Error: Cannot find module '@buswatch/svc-vault'`

**Solution:** Ensure services are linked in root `package.json`:
```bash
# Reinstall dependencies
pnpm install

# Or specific monorepo linking
pnpm link --global
```

---

## Directory Structure (Unchanged)

```
be-services/
├── api-gateway/        Main process (imports all svc-*/)
├── svc-service-bus/
├── svc-storage/
├── svc-functions/
├── svc-vault/
├── svc-postgres/
├── svc-gateway/
├── svc-sandbox/
├── svc-infra/
└── svc-telemetry/

packages/
├── shell/              Main Vite server (imports all mfe-*/)
├── mfe-service-bus/
├── mfe-storage/
├── mfe-functions/
├── mfe-vault/
├── mfe-postgres/
├── mfe-gateway/
├── mfe-sandbox/
├── mfe-infra/
├── mfe-telemetry/
└── shared-sdk/
```

**Key:** Code structure unchanged, only how they're executed in development.

---

## Implementation Details

### Backend Unification

**File:** `be-services/api-gateway/src/main.ts`

```typescript
// Auto-import and register all services
import serviceBusModule from '../svc-service-bus/module'
import vaultModule from '../svc-vault/module'
// ... etc

app.use('/api/service-bus', serviceBusModule)
app.use('/api/vault', vaultModule)
// ... etc

await app.listen(4000)
```

**Result:** All services accessible via single port 4000

### Frontend Unification

**File:** `packages/shell/src/main.tsx`

```typescript
// Lazy-load MFEs as internal modules
const ServiceBusPage = lazy(() => import('@buswatch/mfe-service-bus'))
const VaultPage = lazy(() => import('@buswatch/mfe-vault'))
// ... etc

export const routes = [
  { path: '/service-bus', element: <ServiceBusPage /> },
  { path: '/vault', element: <VaultPage /> },
  // ... etc
]
```

**Result:** All MFEs accessible via single port 5173

---

## Deployment (Unchanged)

For Docker/production:
- Each service still builds separately
- Each MFE still builds to `dist/`
- Microservices profile still available
- Multi-stage Dockerfiles still optimized

**Local development configuration does not affect deployment.**

---

## Next Steps

1. **Start developing:**
   ```bash
   pnpm dev
   # Open http://localhost:5173
   ```

2. **Full environment (optional):**
   ```bash
   pnpm dev:infra      # Terminal 1
   pnpm dev            # Terminal 2
   ```

3. **Read full docs:**
   - [DEVELOPMENT.md](./DEVELOPMENT.md) — Comprehensive guide
   - [DOCKER.md](./DOCKER.md) — Docker deployment
   - [ARCHITECTURE.md](./ARCHITECTURE.md) — System design

---

## FAQ

**Q: Do I need to run `pnpm dev:all`?**
A: No. `pnpm dev` runs everything you need (2 processes).

**Q: Can I run only frontend?**
A: Yes! `pnpm dev:front` runs Shell only.

**Q: Can I run only backend?**
A: Yes! `pnpm dev:back` runs API Gateway only.

**Q: What about Module Federation?**
A: Use `pnpm dev:federated` or `pnpm build:mfe` for federated builds.

**Q: Does this affect Docker deployment?**
A: No. Docker builds remain unchanged.

---

**Version:** 2.0  
**Status:** ✅ Unified Development Ready  
**Updated:** 2024
