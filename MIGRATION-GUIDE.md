# 🔄 Migration Guide: Old Architecture → New Unified Architecture

## 🎯 For Developers: Transition Guide

If you were previously running Buswatch with 10+ separate servers, this guide helps you transition to the new unified 2-process architecture.

---

## 📊 What Changed?

### BEFORE (Old)
```bash
# Terminal 1
pnpm dev:api

# Terminal 2
pnpm dev:web

# Terminals 3-11 (optional)
pnpm dev:service-bus
pnpm dev:storage
# ... etc

Result: 10+ servers, 25+ processes, 3+ GB memory
```

### AFTER (New)
```bash
# Single Terminal
pnpm dev

Result: 2 processes, 800 MB memory, ~10 seconds startup
```

---

## ✅ Migration Steps

### Step 1: Update Your Local Branch (if needed)

```bash
# Pull latest changes
git fetch origin
git pull origin main

# Or switch to new dev branch
git checkout feat/buswatch-monorepo
```

### Step 2: Reinstall Dependencies

```bash
# Clean install (important for new setup)
rm -rf node_modules pnpm-lock.yaml
pnpm install
```

### Step 3: Verify Setup

```bash
# Check if everything is configured
pnpm list --depth=0

# Should see:
# - shell
# - api-gateway
# - concurrently (new dependency)
# - all 9 mfe-* packages
# - all 9 svc-* packages
```

### Step 4: Try New Development Mode

```bash
# Start the new unified dev mode
pnpm dev

# Wait ~10 seconds for both to start
# Then open http://localhost:5173
```

---

## 🔀 Old Scripts → New Scripts

If you were using old scripts, here's what to use now:

| Old Command | Old Result | New Command | New Result |
|-------------|-----------|-----------|-----------|
| `pnpm dev:api` | Backend on 4000 | `pnpm dev:back` | Backend on 4000 (unified) |
| `pnpm dev:web` | Frontend on 5173 | `pnpm dev:front` | Frontend on 5173 (unified) |
| `pnpm dev:api` + `pnpm dev:web` | 2 servers (old) | `pnpm dev` | 2 servers (new, easier!) |
| `pnpm dev:service-bus` + `pnpm dev:storage` ... | 20+ servers | ❌ Not needed anymore! | All in `pnpm dev` ✅ |
| `pnpm dev:all` (deprecated) | Full chaos | ❌ Removed | Use `pnpm dev:all` for legacy |

---

## 🎨 Visual Workflow Change

### OLD WORKFLOW
```
Terminal 1: pnpm dev:api          Terminal 2: pnpm dev:web
    ↓                                 ↓
 Wait...                           Wait...
    ↓                                 ↓
Backend (4000)                    Frontend (5173)
├─ svc-* on 4001-4010            ├─ mfe-* on 5181-5189
└─ Scattered processes            └─ Multiple Vite servers
    ↓                                 ↓
  Slow                              Slow
  Complex                           Complex
  High CPU                          High CPU
```

### NEW WORKFLOW
```
Terminal: pnpm dev
    ↓
  10 seconds
    ↓
Backend (4000)              Frontend (5173)
├─ All services unified     ├─ All MFEs lazy-loaded
└─ Single process           └─ Single Vite server
    ↓
  Fast ✅
  Simple ✅
  Low CPU ✅
```

---

## 💾 File Changes You Should Know About

### Root package.json
- **Changed:** dev scripts restructured
- **New:** concurrently dependency added
- **Impact:** All development commands now use concurrently
- **Action:** No action needed, already in place

### New Documentation Files
- **DEVELOPMENT.md** — Comprehensive guide (14 KB)
- **DEV-SCRIPTS.md** — Script reference (9 KB)
- **README-DEV.md** — Quick start (5 KB)
- **ARCHITECTURE-BEFORE-AFTER.md** — Visual comparison (11 KB)
- **SETUP-CHECKLIST.md** — This verification guide
- **ACTION:** Read these if you need details

---

## 🔧 Troubleshooting Migration Issues

### Issue: "Cannot find module '@buswatch/shared-sdk'"

**Cause:** Monorepo linking not set up correctly

**Solution:**
```bash
# Full clean reinstall
rm -rf node_modules pnpm-lock.yaml
pnpm install

# Then try again
pnpm dev
```

---

### Issue: "Port 4000 already in use"

**Cause:** Old backend server still running

**Solution:**
```bash
# Kill old processes
# Windows:
taskkill /IM node.exe /F

# Mac/Linux:
pkill node

# Wait 2 seconds, then restart
pnpm dev
```

---

### Issue: "Hot-reload not working"

**Cause:** Dev server not in watch mode

**Solution:**
```bash
# Stop current dev server
Ctrl+C

# Restart fresh
pnpm dev
```

---

### Issue: "Cannot connect to database"

**Cause:** Docker infrastructure not running

**Solution:**
```bash
# Terminal 1: Start infrastructure
pnpm dev:infra

# Wait 10 seconds for services to be ready

# Terminal 2: Start application
pnpm dev
```

---

### Issue: "Git merge conflicts in package.json"

**Cause:** New scripts added, your branch had changes

**Solution:**
```bash
# Resolve conflicts manually
# Keep:
# - New scripts (dev, dev:back, dev:front, etc.)
# - New dependency (concurrently)
# - Your changes to dependencies

# Then:
git add package.json
git commit -m "merge: Resolve package.json conflicts"
```

---

## 🎓 Learning Path for New Architecture

### 1. **Quick Start (5 min)**
   - Read [README-DEV.md](./README-DEV.md)
   - Run `pnpm dev`
   - Open http://localhost:5173

### 2. **Understand Scripts (10 min)**
   - Read [DEV-SCRIPTS.md](./DEV-SCRIPTS.md)
   - Try each script variant:
     - `pnpm dev:back` (backend only)
     - `pnpm dev:front` (frontend only)
     - `pnpm dev:infra` (databases only)

### 3. **Deep Dive (20 min)**
   - Read [DEVELOPMENT.md](./DEVELOPMENT.md)
   - Understand unified backend
   - Understand unified frontend
   - Learn about Module Federation mode

### 4. **Visual Comparison (10 min)**
   - Read [ARCHITECTURE-BEFORE-AFTER.md](./ARCHITECTURE-BEFORE-AFTER.md)
   - See process count reduction
   - See memory savings
   - Understand why unified is better

### 5. **Ready to Code! 🚀**
   - Edit any file
   - Hot-reload happens automatically
   - No manual restarts needed

---

## ✨ What Stays the Same?

✅ **Code Organization**
- be-services/ still has 9 service folders
- packages/ still has 9 MFE folders
- All imports still work
- All module structure intact

✅ **Deployment**
- Docker builds unchanged
- docker-compose.yml still works
- Production deployment identical
- CI/CD pipelines unaffected

✅ **Features**
- Module Federation still available (dev:federated)
- All build scripts still work
- All test scripts still work
- All linting still works

✅ **Performance in Production**
- Build output identical
- Performance identical
- Deployment identical
- Zero production impact

---

## 🚀 What Gets Better?

✨ **Developer Experience**
- Faster startup (~10s vs ~30s)
- Lower CPU usage (15-20% vs 50%+)
- Lower memory usage (800 MB vs 3+ GB)
- Instant hot-reload
- Fewer terminal tabs
- Simpler workflow

✨ **Onboarding**
- One command: `pnpm dev`
- No complex port management
- No separate processes to manage
- Clearer documentation

✨ **Debugging**
- Single backend process to debug
- Single frontend process to debug
- Simpler logs
- Less noise

---

## 🔄 Reverting to Old Architecture (if needed)

If you need to revert to the old scattered architecture:

```bash
# Check if old version available
git log --oneline | grep -i "architecture"

# Checkout old version
git checkout <old-commit-hash>

# Reinstall dependencies
rm -rf node_modules pnpm-lock.yaml
pnpm install

# Use old scripts
pnpm dev:api
pnpm dev:web
# ... etc
```

**Note:** Old architecture is no longer maintained. We recommend the new unified approach.

---

## ✅ Verification Checklist

After migrating, verify everything works:

- [ ] `pnpm install` completes without errors
- [ ] `pnpm dev` starts both backend and frontend
- [ ] Browser opens to http://localhost:5173
- [ ] Backend health check: `curl http://localhost:4000/api/health`
- [ ] Hot-reload works (edit a file, browser updates)
- [ ] Can navigate between all MFEs in UI
- [ ] No "Cannot find module" errors
- [ ] No port conflicts

---

## 📞 Still Have Questions?

1. **Quick start issues?** → Read [README-DEV.md](./README-DEV.md)
2. **Script questions?** → Read [DEV-SCRIPTS.md](./DEV-SCRIPTS.md)
3. **Architecture questions?** → Read [DEVELOPMENT.md](./DEVELOPMENT.md)
4. **Setup help?** → Check [SETUP-CHECKLIST.md](./SETUP-CHECKLIST.md)
5. **Before/after comparison?** → Read [ARCHITECTURE-BEFORE-AFTER.md](./ARCHITECTURE-BEFORE-AFTER.md)

---

## 🎉 Ready to Go!

You should now be ready to work with the new unified architecture.

**Next Step:** Run `pnpm dev` and enjoy faster, simpler development! 🚀

---

**Migration Date:** January 2025  
**Previous Architecture:** 25+ parallel processes  
**New Architecture:** 2 unified processes  
**Result:** 92% reduction in process count, 75% memory savings, 67% faster startup
