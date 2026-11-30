# 📚 Buswatch Docker Documentation Index

## 🚀 Start Here

**New to Buswatch Docker?** Start with [**QUICKSTART.md**](./QUICKSTART.md) — 30 seconds to running.

```bash
pnpm docker:up
# Wait 3-5 minutes
# Open http://localhost:5173
```

---

## 📖 Documentation

### [QUICKSTART.md](./QUICKSTART.md) ⚡
**30-second quick start + essential commands**
- 30 seconds to running
- Common commands (up, down, logs, ps)
- URLs for all services
- Troubleshooting tips
- One-liners for common tasks

**Read this first if you:** Want to get started immediately

---

### [DOCKER.md](./DOCKER.md) 🐳
**Comprehensive Docker deployment guide**
- Full service overview (emulators, backend, frontends)
- Deployment modes (full stack, infra-only, microservices)
- Volume management
- Health checks & startup sequence
- Configuration & auto-seeding
- Development workflows
- Real-world scenarios

**Read this if you:** Need complete Docker documentation

---

### [ARCHITECTURE.md](./ARCHITECTURE.md) 🏗️
**System architecture & design documentation**
- Monorepo structure
- Deployment topology (network diagram)
- Service communication patterns
- Build strategy (multi-stage Dockerfiles)
- Auto-seeding strategy
- Volume persistence model
- Deployment modes explanation
- Startup sequence timeline
- Resource usage
- Development workflows
- Key files reference
- Learning resources

**Read this if you:** Need to understand the system design

---

## 🎯 Key Files

| File | Purpose | Type |
|------|---------|------|
| [docker-compose.yml](./docker-compose.yml) | Service orchestration | YAML (430 lines) |
| [docker/Dockerfile.backend](./docker/Dockerfile.backend) | Backend multistage build | Dockerfile |
| [docker/Dockerfile.frontend](./docker/Dockerfile.frontend) | MFE parametrizable build | Dockerfile |
| [docker-entrypoint.sh](./docker-entrypoint.sh) | Auto-seeding script | Shell (140 lines) |
| [.env.docker.example](./.env.docker.example) | Environment template | ENV (60 vars) |
| [docker/nginx.conf](./docker/nginx.conf) | Frontend HTTP config | Nginx conf |
| [docker/servicebus/Config.json](./docker/servicebus/Config.json) | Service Bus seed | JSON |
| [docker/postgres/init.sql](./docker/postgres/init.sql) | PostgreSQL seed | SQL |

---

## 🎓 Learning Path

### Path 1: Just Deploy (5 minutes)
1. Read: [QUICKSTART.md](./QUICKSTART.md) (top section)
2. Run: `pnpm docker:up`
3. Open: http://localhost:5173
4. Done ✅

### Path 2: Understand & Deploy (30 minutes)
1. Read: [QUICKSTART.md](./QUICKSTART.md) (complete)
2. Skim: [ARCHITECTURE.md](./ARCHITECTURE.md) (architecture section)
3. Run: `pnpm docker:up`
4. Read: [DOCKER.md](./DOCKER.md) (deployment modes section)
5. Experiment with modes

### Path 3: Deep Dive (1-2 hours)
1. Read: [QUICKSTART.md](./QUICKSTART.md)
2. Read: [DOCKER.md](./DOCKER.md) (complete)
3. Read: [ARCHITECTURE.md](./ARCHITECTURE.md) (complete)
4. Run: `pnpm docker:up`
5. Explore the codebase:
   - `docker/Dockerfile.backend`
   - `docker/Dockerfile.frontend`
   - `docker-entrypoint.sh`
   - `docker-compose.yml`

---

## ⚡ Common Tasks

### I want to...

**...start everything**
→ [QUICKSTART.md - Start Everything](./QUICKSTART.md#start-everything)

**...view logs**
→ [QUICKSTART.md - View Logs](./QUICKSTART.md#view-logs)

**...develop locally with hot-reload**
→ [DOCKER.md - Mode 2: Desarrollo Local](./DOCKER.md#modo-2-desarrollo-local-hot-reload)

**...understand the system**
→ [ARCHITECTURE.md - Deployment Topology](./ARCHITECTURE.md#-deployment-topology)

**...troubleshoot an issue**
→ [QUICKSTART.md - Troubleshooting](./QUICKSTART.md#-troubleshooting)

**...modify a backend service**
→ [DOCKER.md - Scenario 1: Backend Change](./DOCKER.md#scenario-1-backend-change)

**...modify a frontend MFE**
→ [DOCKER.md - Scenario 2: Frontend Change](./DOCKER.md#scenario-2-frontend-change-hot-reload)

**...understand the architecture**
→ [ARCHITECTURE.md - Build Strategy](./ARCHITECTURE.md#-build-strategy)

**...learn about deployment modes**
→ [DOCKER.md - Modos de Deployment](./DOCKER.md#-modos-de-deployment)

**...access the database**
→ [QUICKSTART.md - One-Liners](./QUICKSTART.md#-one-liners)

---

## 🔗 Quick Links

### Essential Commands

```bash
pnpm docker:up          # Start everything
pnpm docker:down        # Stop everything
pnpm docker:logs        # View backend logs
pnpm docker:ps          # Check service status
pnpm docker:infra       # Start only infrastructure
pnpm docker:clean       # Stop + remove volumes
```

### Service URLs

- **Shell (UI):** http://localhost:5173
- **Backend API:** http://localhost:4000
- **MFEs:** http://localhost:5181-5189
- **API Health:** http://localhost:4000/api/health

### Configuration Files

- **Environment:** `.env.docker`
- **Services:** `docker-compose.yml`
- **Backend Build:** `docker/Dockerfile.backend`
- **Frontend Build:** `docker/Dockerfile.frontend`
- **Backend Startup:** `docker-entrypoint.sh`

---

## 🎯 Deployment Modes at a Glance

| Mode | Command | Use Case |
|------|---------|----------|
| **Full Stack** | `pnpm docker:up` | Complete E2E testing |
| **Infra Only** | `pnpm docker:infra` | Local backend/frontend dev |
| **Microservices** | `--profile microservices` | Service communication testing |

---

## 📊 Service Overview

### Infrastructure (4 emulators)
- **Azurite** — Blob/Queue/Table storage
- **SQL Server** — Required by Service Bus
- **Service Bus** — Message broker (AMQP 5672)
- **PostgreSQL** — Relational database (5432)

### Backend (1 main service)
- **API Gateway** — Main backend (port 4000)
- **9 Microservices** — Optional explicit services (ports 4001-4009)

### Frontend (10 services)
- **Shell** — Host UI (port 5173)
- **9 MFEs** — Micro-frontends (ports 5181-5189)

**Total: 24 services**

---

## 🔐 Security

### Development (Local)
- Credentials in `.env.docker` (auto-generated from template)
- Emulators for local testing only
- No external network exposure

### Production
- Use Azure Key Vault for secrets
- Use environment-specific configs
- Implement proper network policies

---

## ❓ FAQ

**Q: How long does the first build take?**
A: 3-5 minutes depending on your machine. Rebuilds are faster (~1-2 minutes).

**Q: Can I run just the infrastructure locally and develop backend/frontend on my machine?**
A: Yes! Use `pnpm docker:infra` then `pnpm dev`. See [DOCKER.md Mode 2](./DOCKER.md#modo-2-desarrollo-local-hot-reload).

**Q: How do I modify backend code?**
A: Edit `services/be-services/svc-*/`, rebuild with `pnpm docker:up --build`.

**Q: How do I modify frontend code?**
A: Edit `packages/mfe-*/src/`, use `pnpm dev:web` for hot-reload, or rebuild with `pnpm docker:up --build`.

**Q: Where are configs stored?**
A: In `.buswatch-data/` volume, auto-seeded on first run. Changes survive container restarts.

**Q: Can I edit configs without restarting?**
A: Yes! Configs support hot-configuration. POST to `/api/*/config` endpoints to update at runtime.

**Q: What if a service fails to start?**
A: Check logs: `docker compose logs SERVICE_NAME`. See [QUICKSTART.md Troubleshooting](./QUICKSTART.md#-troubleshooting).

**Q: Do I need Docker installed locally?**
A: Yes. Install from https://docs.docker.com/get-docker/

---

## 📝 Git Commits

All Docker infrastructure was implemented in 7 focused commits:

```
9c83082 Docker: Guía Quick Start con ejemplos y troubleshooting
e560b48 Docker: Documentación completa y script de validación
f066797 Docker: Scripts prácticos en package.json
e21cc39 Docker: Configuraciones iniciales (Service Bus, PostgreSQL)
973fed7 Docker Compose: Configuración unificada
55d28c7 Docker: Frontend multistage Dockerfile parametrizable
6e7595a Docker: Backend multistage Dockerfile con auto-seeding
```

---

## ✅ Implementation Checklist

- [x] Multi-stage Dockerfiles (backend & frontend)
- [x] Unified docker-compose.yml with 14 services
- [x] Auto-seeding configuration on first run
- [x] Health checks on all services
- [x] Service discovery via DNS (buswatch-net)
- [x] Persistent volumes
- [x] Parametrizable frontend builds
- [x] CORS headers for Module Federation
- [x] Environment template
- [x] Seed configs (Service Bus, PostgreSQL)
- [x] npm convenience scripts
- [x] Deployment modes (full, infra-only, microservices)
- [x] Comprehensive documentation
- [x] Validation script

---

## 🚀 Next Steps

1. **Install Docker** (if needed): https://docs.docker.com/get-docker/
2. **Read QUICKSTART.md**: [QUICKSTART.md](./QUICKSTART.md)
3. **Run Docker**: `pnpm docker:up`
4. **Access the UI**: http://localhost:5173
5. **Explore**: Navigate through the shell and MFEs
6. **Read more**: [DOCKER.md](./DOCKER.md) and [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## 📞 Support

For issues:
1. Check [QUICKSTART.md Troubleshooting](./QUICKSTART.md#-troubleshooting)
2. Check [DOCKER.md Troubleshooting](./DOCKER.md#-troubleshooting)
3. Run: `docker compose logs SERVICE_NAME` for specific service logs
4. Run: `docker compose ps` to check service status

---

**Last Updated:** 2024
**Version:** 1.0
**Status:** ✅ Production Ready

---

**Ready to get started?** → [QUICKSTART.md](./QUICKSTART.md)
