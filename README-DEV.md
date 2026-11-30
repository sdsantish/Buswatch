# 🚀 Buswatch Local Development Guide

## ⚡ 30-Second Quick Start

```bash
# 1. Install dependencies (first time only)
pnpm install

# 2. Start development (2 processes)
pnpm dev

# 3. Open browser
http://localhost:5173
```

**That's it!** 🎉 Backend on 4000, Frontend on 5173.

---

## 📊 What You Get

```
pnpm dev  →  2 Processes
├─ Backend Global  (4000)
│  └─ All 9 services unified internally
└─ Frontend Global (5173)
   └─ All 9 MFEs loaded as modules
```

**Result:**
- Single Vite server (no ports 5181-5189)
- Single NestJS process (no separate service ports)
- Instant hot-reload for everything
- Lower CPU/memory (~800 MB)

---

## 🎯 Common Tasks

### Just Start Coding

```bash
pnpm dev
```

Then edit any file in:
- `be-services/svc-*/src/` → Backend hot-reloads
- `packages/mfe-*/src/` → Frontend hot-reloads

### Work on Backend Only

```bash
pnpm dev:back
# Edit be-services/* files
```

### Work on Frontend Only

```bash
pnpm dev:front
# Edit packages/mfe-* files
```

### With Databases (PostgreSQL, Service Bus, etc.)

```bash
# Terminal 1
pnpm dev:infra

# Terminal 2 (after infra ready)
pnpm dev
```

### Test Module Federation (Advanced)

```bash
pnpm dev:federated
# MFEs on separate ports: 5181-5189
# Use only for testing federation-specific issues
```

---

## 📁 Project Structure

```
azure-local/
├── be-services/              Backend monorepo
│   ├── api-gateway/          Main process
│   ├── svc-vault/            Service module
│   ├── svc-postgres/         Service module
│   └── ... (9 services)
│
├── packages/                 Frontend monorepo
│   ├── shell/                Main Vite server
│   ├── mfe-vault/            MFE module
│   ├── mfe-postgres/         MFE module
│   └── ... (9 MFEs)
│
├── docker/                   Docker configs
├── docker-compose.yml        Docker orchestration
├── package.json              Root scripts
└── DEVELOPMENT.md            Full guide
```

---

## 🔗 URLs During Development

| Service | URL | Purpose |
|---------|-----|---------|
| **Shell (UI)** | http://localhost:5173 | Main application |
| **Backend API** | http://localhost:4000 | API Gateway |
| **Backend Health** | http://localhost:4000/api/health | Health check |

---

## 🛠️ All Development Scripts

| Script | What It Does |
|--------|-------------|
| **`pnpm dev`** | Backend + Frontend (2 processes) ⭐ |
| `pnpm dev:back` | Backend only |
| `pnpm dev:front` | Frontend only |
| `pnpm dev:infra` | Databases/brokers only (Docker) |
| `pnpm dev:docker` | Infra + 2 processes |
| `pnpm dev:federated` | Shell + 9 separate MFEs |
| `pnpm dev:all` | Everything (25+ processes) |

| Build Script | What It Does |
|-------------|-------------|
| `pnpm build` | Build entire monorepo |
| `pnpm build:web` | Build Shell + MFEs |
| `pnpm build:mfe` | Build all MFEs for Module Federation |

| Docker Script | What It Does |
|-------------|-------------|
| `pnpm docker:up` | Full Docker stack (production-like) |
| `pnpm docker:infra` | Only emulators (Docker) |
| `pnpm docker:down` | Stop Docker services |
| `pnpm docker:ps` | Show Docker status |

---

## 🐛 Troubleshooting

### "Port 4000 already in use"

```bash
# Kill the process
kill -9 $(lsof -t -i:4000)      # Mac/Linux
# or restart your terminal
```

### "Hot-reload not working"

```bash
# Check if dev server is running
# Try restarting dev server
pnpm dev
```

### "Cannot find module '@buswatch/mfe-vault'"

```bash
# Reinstall monorepo packages
pnpm install

# Or full clean install
rm -rf node_modules
pnpm install
```

### "Backend can't connect to database"

```bash
# Start infrastructure first
pnpm dev:infra

# Then start app in another terminal
pnpm dev
```

---

## 📖 Detailed Documentation

For more information, see:

- **[DEVELOPMENT.md](./DEVELOPMENT.md)** — Comprehensive development guide
- **[DEV-SCRIPTS.md](./DEV-SCRIPTS.md)** — All scripts explained
- **[DOCKER.md](./DOCKER.md)** — Docker deployment guide
- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — System architecture

---

## ✨ Key Features

✅ **2 Process Development** — Unified backend + unified frontend  
✅ **Instant Hot-Reload** — All changes reflect immediately  
✅ **Lower Resource Usage** — ~800 MB memory vs 2-3 GB full monorepo  
✅ **Fast Startup** — ~10 seconds vs ~30 seconds full stack  
✅ **Optional Module Federation** — Available for advanced testing  
✅ **Docker Integration** — Emulators available via `pnpm dev:infra`  

---

## 🚀 Next Steps

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Start development:**
   ```bash
   pnpm dev
   ```

3. **Open browser:**
   ```
   http://localhost:5173
   ```

4. **Start editing files** in `be-services/` or `packages/` → Instant hot-reload!

---

## 💡 Tips

- **Use VSCode?** Install "NestJS" and "ES7+ React/Redux/React-Native snippets" extensions
- **Debugging?** Use Chrome DevTools (frontend) or VSCode debugger (backend)
- **Need clean start?** Use `pnpm dev:infra` + `pnpm dev` for full infrastructure + app stack
- **Testing federation?** Use `pnpm dev:federated` or `pnpm docker:up`

---

## 📞 Need Help?

1. Check [DEVELOPMENT.md](./DEVELOPMENT.md) troubleshooting section
2. Check [DEV-SCRIPTS.md](./DEV-SCRIPTS.md) FAQ section
3. Check process output for specific error messages

---

**Ready?** Run `pnpm dev` and start coding! 🎉
