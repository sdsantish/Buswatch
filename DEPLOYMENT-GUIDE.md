# Module 9: Guía de Deployment

## 🚀 Inicio Rápido

### Opción 1: Desarrollo con Hot-Reload (Recomendado)

**Mejor para:** Desarrollo activo con cambios rápidos en código

```bash
# Terminal 1: Backend (puerto 4004)
cd be-services/svc-telemetry
npm install
npm run dev

# Terminal 2: Frontend (puerto 5184)
cd packages/mfe-telemetry
npm install
npm run dev
```

Acceso:
- Backend API: http://localhost:4004/api/telemetry
- Frontend UI: http://localhost:5184

---

### Opción 2: Docker Compose (Producción Local)

**Mejor para:** Simular entorno de producción

```bash
# Compilar imágenes
docker compose -f docker-compose.module-9.yml build

# Levantar servicios
docker compose -f docker-compose.module-9.yml up -d

# Ver logs
docker compose -f docker-compose.module-9.yml logs -f

# Bajar servicios
docker compose -f docker-compose.module-9.yml down
```

Acceso:
- Backend API: http://localhost:4004/api/telemetry
- Frontend UI: http://localhost:5184

---

### Opción 3: Scripts Automatizados

**Windows (PowerShell):**
```powershell
# Desarrollo
.\scripts\deploy-module-9.ps1 dev:backend
.\scripts\deploy-module-9.ps1 dev:frontend

# Docker
.\scripts\deploy-module-9.ps1 docker:up
.\scripts\deploy-module-9.ps1 docker:down
.\scripts\deploy-module-9.ps1 docker:logs

# Testing
.\scripts\deploy-module-9.ps1 test
```

**Linux/Mac (Bash):**
```bash
# Desarrollo
./scripts/deploy-module-9.sh dev:backend
./scripts/deploy-module-9.sh dev:frontend

# Docker
./scripts/deploy-module-9.sh docker:up
./scripts/deploy-module-9.sh docker:down
./scripts/deploy-module-9.sh docker:logs

# Testing
./scripts/deploy-module-9.sh test
```

---

## 📋 Comandos Disponibles

### Script PowerShell (Windows)
```
.\scripts\deploy-module-9.ps1 [comando]

Comandos:
  dev              - Desarrollo con hot-reload (2 terminales)
  dev:backend      - Solo backend en desarrollo
  dev:frontend     - Solo frontend en desarrollo
  docker:build     - Compilar imágenes Docker
  docker:up        - Levantar en Docker
  docker:down      - Bajar de Docker
  docker:logs      - Ver logs
  docker:ps        - Estado de servicios
  test:backend     - Compilar y validar backend
  test:frontend    - Compilar y validar frontend
  test             - Compilar ambos
  clean            - Limpiar node_modules y dist
  curl:status      - Ver estado del buffer
  curl:config      - Ver configuración
  curl:test-event  - Enviar evento de prueba
```

### Script Bash (Linux/Mac)
```
./scripts/deploy-module-9.sh [comando]

Mismo conjunto de comandos que PowerShell
```

---

## 🐳 Docker Compose Files

### docker-compose.module-9.yml
Standalone compose para Module 9 solamente:
```yaml
services:
  svc-telemetry:
    - Backend en puerto 4004
    - Volumen de datos: telemetry-data
    - Health check integrado

  mfe-telemetry:
    - Frontend en puerto 5184
    - Build multistage con Vite
    - Depende de svc-telemetry
```

**Uso:**
```bash
docker compose -f docker-compose.module-9.yml up -d
```

### docker-compose.yml (Integración)
Compose principal del monorepo con soporte para Module 9:
```bash
# Solo infraestructura (emuladores)
docker compose up -d

# Con Module 9
docker compose --profile telemetry up -d

# Con api-gateway + web + Module 9
docker compose --profile app --profile telemetry up -d
```

---

## 📊 Endpoints Disponibles

### Backend (Puerto 4004)

**Ingesta:**
```bash
# Single event
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/json" \
  -d '{"time":"2024-01-15T10:30:45.123Z","iKey":"test",...}'

# NDJSON (line-delimited)
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/x-ndjson" \
  --data-binary @events.ndjson

# GZIP compressed
gzip -c events.ndjson | curl -X POST http://localhost:4004/v2/track \
  -H "Content-Encoding: gzip" \
  --data-binary @-
```

**Retrieval:**
```bash
# Get status
curl http://localhost:4004/api/telemetry/status

# Get configuration
curl http://localhost:4004/api/telemetry/config

# Get events with filters
curl 'http://localhost:4004/api/telemetry/events?operationId=|abc123&limit=100'

# Generate connection string
curl -X POST http://localhost:4004/api/telemetry/connection-string \
  -H "Content-Type: application/json" \
  -d '{"host":"localhost","port":4004}'

# Clear buffer
curl -X DELETE http://localhost:4004/api/telemetry/events
```

### Frontend (Puerto 5184)

**UI:**
```
http://localhost:5184/
```

**Module Federation Entry:**
```
http://localhost:5184/remoteEntry.js
```

---

## 🔧 Configuración

### Variables de Entorno

**Backend (svc-telemetry):**
```bash
PORT=4004                              # Puerto HTTP
NODE_ENV=production|development        # Entorno
BUSWATCH_DATA_DIR=/data                # Directorio de datos
LOG_LEVEL=debug|info|warn|error        # Nivel de logs
```

**Frontend (mfe-telemetry):**
```bash
VITE_TELEMETRY_API_URL=http://svc-telemetry:4004
                                       # URL backend (usado en Docker)
```

### Archivo de Configuración

`.buswatch-data/telemetry.config.json`:
```json
{
  "ringBufferSize": 10000,
  "flushIntervalMs": 100,
  "excludeServices": [],
  "excludeFilter": [],
  "connectionString": "InstrumentationKey=...;IngestionEndpoint=http://..."
}
```

---

## 📦 Volúmenes Docker

**telemetry-data:**
- Persiste configuración y eventos
- Ruta en contenedor: `/data`
- Ruta en host: `docker volume inspect buswatch-telemetry-data`

**buswatch-data:** (volumen compartido)
- Ruta en contenedor: `/data`
- Usado por todos los servicios

---

## 🧪 Testing

### Validar Backend

```bash
# 1. Compilar sin errores
cd be-services/svc-telemetry
npm run build

# 2. Verificar tipos TypeScript
npm run build

# 3. Iniciar y verificar health check
npm run dev
curl http://localhost:4004/api/telemetry/status
```

### Validar Frontend

```bash
# 1. Compilar
cd packages/mfe-telemetry
npm run build

# 2. Verificar bundle
ls -lh dist/

# 3. Verificar remoteEntry.js
cat dist/remoteEntry.js | head -20
```

### End-to-End

```bash
# Terminal 1: Backend
cd be-services/svc-telemetry && npm run dev

# Terminal 2: Frontend
cd packages/mfe-telemetry && npm run dev

# Terminal 3: Enviar evento de prueba
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/json" \
  -d '{
    "time":"'$(date -u +%Y-%m-%dT%H:%M:%S.000Z)'",
    "iKey":"test",
    "tags":{"ai.operation.id":"|test-123","ai.cloud.role":"test-service"},
    "data":{"baseType":"MessageData","baseData":{"message":"Test event","severityLevel":1}}
  }'

# Verificar en frontend
# http://localhost:5184 → Center panel debe mostrar el evento
```

---

## 🔍 Troubleshooting

### Backend no inicia

**Error:** `Port 4004 already in use`

```bash
# Encontrar proceso usando puerto
# Windows
netstat -ano | findstr :4004

# Linux/Mac
lsof -i :4004

# Matar proceso
# Windows
taskkill /PID <PID> /F

# Linux/Mac
kill -9 <PID>
```

### Docker: Permission denied for /var/run/docker.sock

```bash
# Linux: Agregar usuario a grupo docker
sudo usermod -aG docker $USER

# Reiniciar Docker daemon
sudo systemctl restart docker
```

### Frontend no conecta con backend

```bash
# Verificar CORS
curl -i -X OPTIONS http://localhost:4004/v2/track

# Verificar API está corriendo
curl http://localhost:4004/api/telemetry/status

# Verificar VITE_TELEMETRY_API_URL en docker-compose
```

### Buffer lleno o memoria alta

```bash
# Reducir ringBufferSize en config
curl -X POST http://localhost:4004/api/telemetry/config \
  -H "Content-Type: application/json" \
  -d '{"ringBufferSize":5000}'

# Limpiar buffer
curl -X DELETE http://localhost:4004/api/telemetry/events
```

---

## 📈 Monitoreo

### Ver estado en tiempo real

```bash
# Estado del buffer
curl http://localhost:4004/api/telemetry/status | jq .

# Eventos recientes
curl 'http://localhost:4004/api/telemetry/events?limit=10' | jq .

# Logs Docker
docker compose -f docker-compose.module-9.yml logs -f svc-telemetry
docker compose -f docker-compose.module-9.yml logs -f mfe-telemetry
```

### Health Checks

```bash
# Backend
curl http://localhost:4004/api/telemetry/status

# Frontend
curl http://localhost:5184/

# Docker health
docker compose -f docker-compose.module-9.yml ps
```

---

## 🚀 Deployment a Producción

### Dockerfile para Producción

**Backend:**
```bash
docker build \
  --build-arg APP=svc-telemetry \
  -f be-services/Dockerfile \
  -t buswatch-svc-telemetry:latest \
  .
```

**Frontend:**
```bash
docker build \
  -f packages/mfe-telemetry/Dockerfile \
  -t buswatch-mfe-telemetry:latest \
  .
```

### Push a Registry

```bash
docker tag buswatch-svc-telemetry:latest \
  myregistry.azurecr.io/buswatch-svc-telemetry:latest

docker push myregistry.azurecr.io/buswatch-svc-telemetry:latest

# Similar para frontend
```

### Kubernetes (Optional)

Ver `MODULE-9-INTEGRATION.md` para manifiestos de Kubernetes.

---

## 📚 Referencias

- Backend README: `be-services/svc-telemetry/README.md`
- Frontend README: `packages/mfe-telemetry/README.md`
- Integration Guide: `MODULE-9-INTEGRATION.md`
- Delivery Report: `MODULE-9-DELIVERY.md`
- Quick Start: `MODULE-9-SUMMARY.md`

---

## ✅ Checklist de Deployment

- [ ] Backend compilado sin errores
- [ ] Frontend compilado sin errores
- [ ] Docker images compiladas
- [ ] docker-compose levantado exitosamente
- [ ] Health checks verdes
- [ ] Backend responde a /api/telemetry/status
- [ ] Frontend accesible en http://localhost:5184
- [ ] Evento de prueba enviado exitosamente
- [ ] Evento visible en frontend UI
- [ ] Logs sin errores
- [ ] Volúmenes de datos persistiendo
- [ ] CORS habilitado

---

**🎯 Module 9 está listo para deployment local y producción.**
