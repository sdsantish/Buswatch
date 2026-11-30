# ✅ Buswatch Development Environment Checklist

## 🚀 Pre-Flight Checklist (Before First Run)

Run this checklist before starting development to ensure your environment is properly configured.

### 1. Prerequisites Installed

```bash
# Check Node.js version (should be 18+)
node --version

# Check pnpm version (should be 8+)
pnpm --version

# Check Git
git --version
```

**Expected Output:**
```
v18.0.0 or higher ✅
8.0.0 or higher ✅
git version 2.x.x ✅
```

**If not installed:**
- [Node.js](https://nodejs.org/) - Install LTS version
- [pnpm](https://pnpm.io/installation) - Run `npm install -g pnpm`
- [Git](https://git-scm.com/) - Install from official site

---

### 2. Repository Cloned & Initialized

```bash
# Navigate to project directory
cd C:\devspace\Contoso\Contoso\0\ -\ Utils\azure-local

# Verify git is initialized
git status

# Verify branch
git branch -a
```

**Expected:**
- Not on a detached HEAD ✅
- Main branch present ✅
- No git errors ✅

---

### 3. Dependencies Installed

```bash
# Install all dependencies (first time only)
pnpm install

# Verify installation
pnpm list --depth=0
```

**Expected:**
- No error messages ✅
- Root packages listed (shell, api-gateway, etc.) ✅
- concurrently installed ✅

**If fails:**
```bash
# Clean install
rm -rf node_modules pnpm-lock.yaml
pnpm install
```

---

### 4. Workspace Structure Verified

```bash
# Check backend services
ls -la be-services/

# Check frontend packages
ls -la packages/

# Verify workspace config
cat pnpm-workspace.yaml
```

**Expected Folders:**
```
be-services/
├── api-gateway/        ✅
├── svc-service-bus/    ✅
├── svc-storage/        ✅
├── svc-functions/      ✅
├── svc-vault/          ✅
├── svc-postgres/       ✅
├── svc-sandbox/        ✅
├── svc-infra/          ✅
├── svc-gateway/        ✅
└── svc-telemetry/      ✅

packages/
├── shell/              ✅
├── mfe-service-bus/    ✅
├── mfe-storage/        ✅
├── mfe-functions/      ✅
├── mfe-vault/          ✅
├── mfe-postgres/       ✅
├── mfe-sandbox/        ✅
├── mfe-infra/          ✅
├── mfe-gateway/        ✅
├── mfe-telemetry/      ✅
└── shared-sdk/         ✅
```

---

### 5. Environment Files

```bash
# Check if .env files exist
ls -la .env*

# Verify example configs
ls -la config.example.json
```

**Expected:**
```
.env.docker          ✅
.env.docker.example  ✅
config.example.json  ✅
config.json          ✅
```

**If missing:**
```bash
# Copy example config
cp config.example.json config.json
cp .env.docker.example .env.docker
```

---

### 6. Docker Configuration (Optional)

```bash
# Check if Docker is installed
docker --version

# Check if Docker is running
docker ps

# Verify docker-compose
docker-compose --version
```

**Expected (if using Docker):**
```
Docker version 20.x.x ✅
Docker daemon running ✅
docker-compose version 2.x.x ✅
```

**If Docker not available:**
- Development still works without it ✅
- Just skip `pnpm dev:infra` and `pnpm dev:docker`
- Backend and frontend will run fine

---

## ✅ Post-Installation Verification

### 1. Build Test

```bash
# Quick build test (1-2 minutes)
pnpm build:web
```

**Expected:**
- No error messages ✅
- dist/ folder created ✅
- All MFEs built ✅

---

### 2. Development Mode Test

```bash
# Start development (should start in ~10 seconds)
pnpm dev

# In another terminal, test health endpoint
curl http://localhost:4000/api/health
```

**Expected:**
- Backend starts on http://localhost:4000 ✅
- Frontend starts on http://localhost:5173 ✅
- Health endpoint returns 200 ✅
- No process crashes ✅

**Stop with:** `Ctrl+C` in terminal

---

### 3. Hot-Reload Test

```bash
# In pnpm dev terminal, modify a file:
# Edit: packages/shell/src/main.tsx

# Browser should refresh automatically
# (Check browser console for HMR messages)
```

**Expected:**
- File change detected instantly ✅
- No manual refresh needed ✅
- Changes visible in browser ✅

---

## 🐛 Troubleshooting Guide

### "Cannot find module '@buswatch/mfe-*'"

**Solution:**
```bash
# Reinstall monorepo
pnpm install

# Or full clean
rm -rf node_modules .pnpm-store pnpm-lock.yaml
pnpm install
```

---

### "Port 4000/5173 already in use"

**Solution:**
```bash
# Check what's using the port
netstat -ano | findstr :4000  # Windows
lsof -i :4000                 # Mac/Linux

# Kill the process
taskkill /PID <PID> /F  # Windows
kill -9 <PID>           # Mac/Linux
```

---

### "Cannot connect to database"

**Solution:**
```bash
# Start Docker infrastructure first
pnpm dev:infra

# Wait for services to be ready (5-10 seconds)

# Then in another terminal
pnpm dev
```

---

### "Hot-reload not working"

**Solution:**
```bash
# Check if dev server is running
# Try restarting dev server
Ctrl+C
pnpm dev
```

---

### "pnpm: command not found"

**Solution:**
```bash
# Install pnpm globally
npm install -g pnpm

# Verify installation
pnpm --version
```

---

### "Build failed with TypeScript errors"

**Solution:**
```bash
# Check TypeScript version
pnpm list typescript

# If outdated, update
pnpm add -D typescript@latest

# Then rebuild
pnpm build:web
```

---

## 📋 Quick Reference

| Task | Command | Time |
|------|---------|------|
| Install dependencies | `pnpm install` | 2-5 min |
| Start development | `pnpm dev` | ~10 sec |
| Run tests | `pnpm test` | 1-5 min |
| Build for production | `pnpm build` | 2-5 min |
| Start Docker infra | `pnpm dev:infra` | 10-15 sec |
| Lint code | `pnpm lint` | 30-60 sec |
| Check types | `pnpm type-check` | 1-2 min |

---

## 🎯 Ready to Start?

```bash
# 1. Verify everything
pnpm dev

# 2. Open browser
http://localhost:5173

# 3. Start editing!
# Edit any file in be-services/ or packages/ → Instant hot-reload
```

---

## 📞 Need Help?

1. **Quick questions?** Check [DEV-SCRIPTS.md](./DEV-SCRIPTS.md)
2. **Architecture help?** Check [DEVELOPMENT.md](./DEVELOPMENT.md)
3. **Before/after comparison?** Check [ARCHITECTURE-BEFORE-AFTER.md](./ARCHITECTURE-BEFORE-AFTER.md)
4. **Docker issues?** Check [DOCKER.md](./DOCKER.md)
5. **Git workflow?** Check [README.md](./README.md)

---

## ✨ You're All Set!

Your environment is ready for development. 🚀

**Next Step:** Run `pnpm dev` and start coding!

---

**Last Updated:** 2025 | Version: 2.0 (Unified Architecture)
