# 🚀 Module 9 Telemetry - Quick Start

## ⚡ 30-Second Setup

### Option A: Docker (Recommended)
```powershell
# Windows
cd C:\devspace\Contoso\Contoso\0\ - Utils\azure-local
docker compose -f docker-compose.module-9.yml up -d --build

# Then open browser
start http://localhost:5184
```

```bash
# Linux/Mac
cd azure-local
docker compose -f docker-compose.module-9.yml up -d --build
open http://localhost:5184
```

### Option B: Development (Hot-Reload)
```bash
# Terminal 1
cd be-services/svc-telemetry
npm install && npm run dev

# Terminal 2
cd packages/mfe-telemetry
npm install && npm run dev

# Access
http://localhost:5184
```

---

## 🔗 Key URLs

| Service | URL | Purpose |
|---------|-----|---------|
| **Frontend** | http://localhost:5184 | 3-column telemetry UI |
| **Backend Status** | http://localhost:4004/api/telemetry/status | Health check |
| **Config API** | http://localhost:4004/api/telemetry/config | Settings |
| **Events API** | http://localhost:4004/api/telemetry/events | Query events |
| **Ingest Endpoint** | http://localhost:4004/v2/track | Send telemetry |

---

## 📋 Common Commands

```powershell
# PowerShell
.\scripts\deploy-module-9.ps1 dev              # Start dev mode
.\scripts\deploy-module-9.ps1 dev:backend      # Backend only
.\scripts\deploy-module-9.ps1 dev:frontend     # Frontend only
.\scripts\deploy-module-9.ps1 docker:up        # Start Docker
.\scripts\deploy-module-9.ps1 docker:down      # Stop Docker
.\scripts\deploy-module-9.ps1 docker:logs      # View logs
.\scripts\deploy-module-9.ps1 curl:status      # Check status
.\scripts\deploy-module-9.ps1 curl:test-event  # Send test event
.\scripts\deploy-module-9.ps1 test             # Compile check
```

```bash
# Bash/Linux/Mac
./scripts/deploy-module-9.sh dev
./scripts/deploy-module-9.sh docker:up
./scripts/deploy-module-9.sh curl:status
# ... same commands as PowerShell
```

---

## ✅ Verify Installation

```bash
# 1. Backend running?
curl http://localhost:4004/api/telemetry/status
# Should return: {"eventCount": 0, ...}

# 2. Frontend loads?
curl http://localhost:5184/
# Should return: HTML

# 3. Send test event
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/json" \
  -d '{
    "time": "2024-01-15T10:30:45Z",
    "iKey": "test",
    "name": "Microsoft.ApplicationInsights.Event",
    "data": {
      "baseType": "EventData",
      "baseData": {
        "ver": 2,
        "name": "TestEvent",
        "properties": {
          "service": "telemetry-service"
        }
      }
    }
  }'
# Should return: 200 OK

# 4. Check UI
# Open http://localhost:5184
# Event should appear in center panel
```

---

## 🐳 Docker Quick Reference

```bash
# Build images
docker compose -f docker-compose.module-9.yml build

# Start services
docker compose -f docker-compose.module-9.yml up -d

# View logs
docker compose -f docker-compose.module-9.yml logs -f svc-telemetry
docker compose -f docker-compose.module-9.yml logs -f mfe-telemetry

# Check services status
docker compose -f docker-compose.module-9.yml ps

# Stop services
docker compose -f docker-compose.module-9.yml down

# Rebuild and restart
docker compose -f docker-compose.module-9.yml down
docker compose -f docker-compose.module-9.yml up -d --build

# Access container
docker exec -it module-9-svc-telemetry-1 bash
docker exec -it module-9-mfe-telemetry-1 bash

# Clean up everything
docker compose -f docker-compose.module-9.yml down -v
```

---

## 📁 Project Structure

```
be-services/svc-telemetry/
├── src/
│   ├── types.ts                 ← Azure AI schema
│   ├── services/
│   │   ├── telemetry-ingest.service.ts    ← Ring buffer
│   │   ├── hot-config.service.ts          ← Config
│   │   └── telemetry-websocket.service.ts ← WebSocket
│   ├── telemetry.controller.ts  ← REST API
│   └── telemetry.module.ts      ← GZIP/NDJSON middleware
├── Dockerfile
├── package.json
└── README.md

packages/mfe-telemetry/
├── src/
│   ├── App.tsx                  ← Main component
│   ├── components/
│   │   ├── LeftPanel.tsx        ← Filters
│   │   ├── CenterPanel.tsx      ← Live stream
│   │   └── RightPanel.tsx       ← Inspector
│   ├── services/
│   │   └── TelemetryAdminService.ts ← HTTP client
│   └── App.css                  ← Styling
├── Dockerfile
├── vite.config.ts               ← Module Federation
└── package.json
```

---

## 🔧 Configuration

### Backend Config (.buswatch-data/telemetry.config.json)
```json
{
  "ringBufferSize": 10000,
  "flushIntervalMs": 100,
  "excludeServices": [],
  "connectionString": "InstrumentationKey=test"
}
```

### Frontend Config
```typescript
// Auto-configured via API
// No local config file needed
// Uses backend connection string
```

---

## 📚 Full Documentation

| File | Purpose |
|------|---------|
| **MODULE-9-DOCKER-SETUP.md** | Complete setup guide (START HERE) |
| **DEPLOYMENT-GUIDE.md** | Detailed deployment docs |
| **MODULE-9-INTEGRATION.md** | Integration checklist |
| **MODULE-9-DELIVERY.md** | Implementation details |
| **MODULE-9-SUMMARY.md** | Executive summary |
| **be-services/svc-telemetry/README.md** | Backend API docs |
| **packages/mfe-telemetry/README.md** | Frontend guide |

---

## 🆘 Troubleshooting

**Backend not starting?**
```bash
# Check ports
netstat -ano | findstr :4004  # Windows
lsof -i :4004                 # Mac/Linux

# Check logs
docker compose -f docker-compose.module-9.yml logs svc-telemetry
```

**Frontend not loading?**
```bash
# Check port
netstat -ano | findstr :5184  # Windows
lsof -i :5184                 # Mac/Linux

# Check CORS
curl -v http://localhost:5184
```

**Events not appearing?**
```bash
# Verify backend receives event
docker exec -it module-9-svc-telemetry-1 curl http://localhost:4004/api/telemetry/status

# Check frontend is polling
# Open browser DevTools → Network tab
# Should see GET requests to /api/telemetry/events every 1000ms
```

**Docker build fails?**
```bash
# Clear cache and rebuild
docker compose -f docker-compose.module-9.yml down -v
docker compose -f docker-compose.module-9.yml build --no-cache

# Check Docker daemon
docker ps  # Should work
```

---

## 🎯 Next Steps

1. **Choose deployment option** (Docker or Dev)
2. **Start services** (see commands above)
3. **Verify installation** (curl tests)
4. **Open frontend** (http://localhost:5184)
5. **Send test event** (curl command)
6. **View in UI** (should appear in center panel)

---

## 💡 Tips

- **Hot-Reload:** Use `npm run dev` for instant feedback
- **Docker:** Use `--profile telemetry` for integration with other modules
- **Scripts:** Available in `scripts/deploy-module-9.{ps1,sh}`
- **Config:** Persists in `.buswatch-data/telemetry.config.json`
- **Logs:** View with `docker compose logs -f`
- **Debugging:** Backend runs with Node inspector on port 9229

---

**🎉 Module 9 is ready to go!**

Questions? See **MODULE-9-DOCKER-SETUP.md** for comprehensive guide.
