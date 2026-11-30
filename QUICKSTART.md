# 🚀 Buswatch Docker - Quick Start

## ⚡ 30 Seconds to Running

```bash
# 1. Install Docker (if needed)
# https://docs.docker.com/get-docker/

# 2. Clone/navigate to the repo
cd azure-local

# 3. Lift off 🚀
pnpm docker:up

# 4. Wait ~3-5 minutes for builds
# Watch the build progress

# 5. Open browser
# http://localhost:5173
```

**Done! 🎉**

---

## 📝 Common Commands

### Start Everything

```bash
pnpm docker:up                # Build + run all services
docker compose up -d          # Same thing (without npm)
```

**Output:**
```
✓ buswatch-azurite        (Healthy in 10s)
✓ buswatch-mssql          (Healthy in 30s)
✓ buswatch-service-bus    (Healthy in 60s)
✓ buswatch-postgres       (Healthy in 15s)
✓ buswatch-backend        (Healthy in 90s)
✓ buswatch-shell          (Ready in 120s)
✓ buswatch-mfe-vault      (Ready in 120s)
... (9 MFEs total)
```

---

### Stop Everything

```bash
pnpm docker:down          # Stop (keeps data)
docker compose down       # Same
```

---

### View Logs

```bash
pnpm docker:logs          # Backend logs (live)
docker compose logs -f    # All services (live)
docker compose logs -f buswatch-postgres  # Specific service
```

---

### Check Status

```bash
pnpm docker:ps            # Service status
docker compose ps
```

**Output Example:**
```
NAME                      STATUS
buswatch-azurite          Up (healthy)
buswatch-backend          Up (healthy)
buswatch-shell            Up (healthy)
buswatch-mfe-vault        Up (healthy)
...
```

---

### Clean Everything

```bash
pnpm docker:clean         # Stop + remove volumes
docker compose down -v    # Same
```

⚠️ **Warning:** This deletes database data, blobs, and config files.

---

## 🌐 URLs

| Service | URL |
|---------|-----|
| **Shell** (UI Hub) | http://localhost:5173 |
| **Service Bus MFE** | http://localhost:5181 |
| **Storage MFE** | http://localhost:5182 |
| **Functions MFE** | http://localhost:5183 |
| **Telemetry MFE** | http://localhost:5184 |
| **Gateway MFE** | http://localhost:5185 |
| **Vault MFE** | http://localhost:5186 |
| **Postgres MFE** | http://localhost:5187 |
| **Sandbox MFE** | http://localhost:5188 |
| **Infra MFE** | http://localhost:5189 |
| **Backend API** | http://localhost:4000 |
| **Backend Health** | http://localhost:4000/api/health |

---

## 🔧 Development Modes

### Mode 1: Full Production-Like (Default)

```bash
pnpm docker:up
```

**Includes:**
- All 4 emulators
- Backend compiled in Docker
- 10 frontends as Nginx services
- Perfect for E2E testing

---

### Mode 2: Local Development (Hot-Reload)

```bash
# Terminal 1: Infrastructure only
pnpm docker:infra

# Terminal 2: Backend dev server
pnpm dev:api

# Terminal 3: Frontend dev server
pnpm dev:web
```

**Benefits:**
- Instant feedback
- Hot-reload on file change
- Easier debugging

---

### Mode 3: Microservices Explicit

```bash
docker compose --profile microservices up -d --build
```

**Includes:**
- Backend on 4000
- 9 services on ports 4001-4009
- Good for testing inter-service communication

---

## 🐛 Troubleshooting

### Services won't start

```bash
# Check Docker is running
docker ps

# Check logs
docker compose logs buswatch-backend

# Common issues:
# - Port 4000 or 5173 in use
# - Not enough disk space
# - Docker daemon not running
```

---

### Backend can't connect to emulators

```bash
# Check network
docker network ls | grep buswatch

# Check connectivity
docker compose exec buswatch-backend \
  curl -f http://buswatch-postgres:5432

# If failed: restart services
docker compose restart
```

---

### Database not persisting

```bash
# Check volumes
docker volume ls | grep buswatch

# Inspect volume
docker volume inspect buswatch_postgres-data

# If lost: recreate
docker compose down -v
docker compose up -d
```

---

### Frontend shows blank page

```bash
# Check frontend logs
docker compose logs buswatch-shell

# Check if backend is reachable
curl http://localhost:4000/api/health

# Reload browser
# Ctrl+Shift+R (hard refresh)
```

---

## 📊 Docker Compose Files

**Main files:**

- `docker-compose.yml` — Service definitions
- `docker/Dockerfile.backend` — Backend build
- `docker/Dockerfile.frontend` — MFE build
- `docker-entrypoint.sh` — Initialization
- `.env.docker` — Environment variables

**Seed configs (auto-generated on first run):**

- `docker/servicebus/Config.json`
- `docker/postgres/init.sql`

---

## 💾 Persistent Data

**Default locations:**

```
.buswatch-data/           → Backend configuration
  ├── gateway.config.json
  ├── vault.config.json
  ├── postgres.config.json
  ├── servicebus.config.json
  └── initialized.flag

postgres-data/            → PostgreSQL data
azurite-data/             → Blob/Queue storage
mssql-data/               → SQL Server data
```

**Edit configs during runtime:**

```bash
# Example: Edit vault config
# File: .buswatch-data/vault.config.json
# Then restart backend:
docker compose restart buswatch-backend
```

---

## 🎯 Real-World Scenarios

### I want to test a backend change

```bash
# 1. Edit services/be-services/svc-vault/src/...
# 2. Rebuild
pnpm docker:up --build

# 3. Test
curl http://localhost:4000/api/vault/secrets
```

---

### I want to test a frontend change

```bash
# 1. Use dev mode for hot-reload
pnpm docker:infra
pnpm dev:web

# 2. Edit packages/mfe-vault/src/...
# 3. Vite auto-reloads on save
# 4. Test on http://localhost:5186
```

---

### I want to test integration

```bash
# 1. Full stack
pnpm docker:up

# 2. Use the UI to test features
# http://localhost:5173

# 3. Check backend logs
docker compose logs -f buswatch-backend

# 4. See what services are running
docker compose ps
```

---

### I want to reset everything

```bash
# 1. Stop and remove all data
pnpm docker:clean

# 2. Fresh start
pnpm docker:up

# 3. Backend auto-seeds default configs
# 4. Database initialized with schema + sample data
```

---

## 📈 Performance Tips

### Speed up builds

```bash
# Docker buildkit (faster)
export DOCKER_BUILDKIT=1
docker compose build

# Or via compose
DOCKER_BUILDKIT=1 docker compose build
```

---

### Reduce memory usage

Use infra-only mode + local dev:

```bash
pnpm docker:infra    # ~1 GB
pnpm dev:web         # ~200 MB locally
# Total: ~1.2 GB vs 2 GB full Docker
```

---

### Monitor resource usage

```bash
docker stats

# Or continuous monitoring
watch docker stats
```

---

## 🔐 Security Notes

### Development

`.env.docker` contains **default** credentials:
- `POSTGRES_PASSWORD=buswatch`
- `MSSQL_SA_PASSWORD=BusWatchLocal_123!`
- SQL Server is NOT exposed externally

### Production

Never use development `.env.docker` in production. Use:
- Real secrets from Azure Key Vault
- Environment-specific configuration
- Role-based access control
- Network isolation

---

## 📚 More Info

- Full guide: [DOCKER.md](./DOCKER.md)
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)
- Docker docs: https://docs.docker.com/

---

## ✨ One-Liners

```bash
# Start everything
pnpm docker:up

# View everything
docker compose logs -f

# Stop everything
pnpm docker:down

# Reset everything
pnpm docker:clean && pnpm docker:up

# Just infrastructure
pnpm docker:infra

# Backend + local frontend dev
pnpm docker:infra && pnpm dev:web

# Check health
curl http://localhost:4000/api/health

# Access database directly
docker compose exec buswatch-postgres psql -U buswatch -d buswatch

# Access Service Bus (Bash)
docker compose exec buswatch-service-bus bash
```

---

## 🎓 Learning Resources

1. **First time?**
   - Run: `pnpm docker:up`
   - Wait: 3-5 minutes
   - Open: http://localhost:5173
   - Explore the UI

2. **Want to understand architecture?**
   - Read: [ARCHITECTURE.md](./ARCHITECTURE.md)
   - Inspect: `docker-compose.yml`

3. **Want to modify services?**
   - Edit: `services/be-services/svc-*/`
   - Rebuild: `pnpm docker:up --build`

4. **Want to develop locally?**
   - Read: [DOCKER.md - Local Development](./DOCKER.md#modo-2-desarrollo-local-hot-reload)
   - Run: `pnpm docker:infra && pnpm dev`

---

**Happy Dockering! 🐳**
