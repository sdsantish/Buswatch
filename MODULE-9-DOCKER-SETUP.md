# 🚀 Module 9 Deployment - Complete Setup

## Status: ✅ FULLY CONFIGURED FOR LOCAL & DOCKER DEPLOYMENT

Todos los archivos de deployment están listos. Aquí está lo que se preparó:

---

## 📂 Archivos de Deployment Creados

### Docker Configuration
✅ **be-services/svc-telemetry/Dockerfile**
- Build multistage (build → production)
- Node.js 24-alpine optimizado
- Listo para docker compose

✅ **packages/mfe-telemetry/Dockerfile**
- Build multistage con Vite
- Sirviendo con http-server
- Optimizado para producción

✅ **docker-compose.module-9.yml**
- Standalone compose solo Module 9
- Networking y health checks
- Volúmenes para persistencia
- Listo para: `docker compose -f docker-compose.module-9.yml up -d`

✅ **docker-compose.yml** (actualizado)
- Integración con monorepo
- Perfil `--profile telemetry` para agregar svc-telemetry
- Volumen `buswatch-telemetry-data` para persistencia

### Automation Scripts
✅ **scripts/deploy-module-9.ps1** (Windows)
- 15 comandos automatizados
- Colores y mensajes informativos
- Desarrollo, Docker, testing, troubleshooting

✅ **scripts/deploy-module-9.sh** (Linux/Mac)
- Idéntica funcionalidad a PowerShell
- Compatible con bash/sh

### Documentation
✅ **DEPLOYMENT-GUIDE.md**
- Guía completa de deployment
- 3 opciones de inicio (dev, docker, scripts)
- Endpoints, configuración, troubleshooting
- Checklist de deployment

---

## 🎯 Opciones de Deployment

### Opción 1️⃣: Desarrollo Local (Hot-Reload) ⭐ RECOMENDADO

**Mejor para:** Desarrollo activo

**Terminal 1 - Backend:**
```bash
cd be-services/svc-telemetry
npm install
npm run dev
# → http://localhost:4004/api/telemetry
```

**Terminal 2 - Frontend:**
```bash
cd packages/mfe-telemetry
npm install
npm run dev
# → http://localhost:5184
```

✅ Hot-reload de código automático
✅ Debugging fácil
✅ Cambios instantáneos

---

### Opción 2️⃣: Docker Compose Standalone

**Mejor para:** Simular producción localmente

```bash
# Compilar imágenes (una sola vez o cuando cambies código)
docker compose -f docker-compose.module-9.yml build

# Levantar servicios
docker compose -f docker-compose.module-9.yml up -d

# Ver logs
docker compose -f docker-compose.module-9.yml logs -f

# Verificar estado
docker compose -f docker-compose.module-9.yml ps

# Bajar servicios
docker compose -f docker-compose.module-9.yml down
```

✅ Mismo entorno que producción
✅ Fácil de limpiar
✅ Volúmenes persistentes

---

### Opción 3️⃣: Integración con Monorepo

**Mejor para:** Desarrollo completo con todos los módulos

```bash
# Solo infraestructura (emuladores)
docker compose up -d

# Con Module 9
docker compose --profile telemetry up -d

# Con API Gateway + Shell + Module 9
docker compose --profile app --profile telemetry up -d
```

✅ Integración con otros módulos
✅ Compartir servicios (emulator, mssql, etc.)
✅ Networking automático

---

### Opción 4️⃣: Scripts Automatizados (Windows)

**PowerShell:**
```powershell
# Desarrollo
.\scripts\deploy-module-9.ps1 dev

# Backend solamente
.\scripts\deploy-module-9.ps1 dev:backend

# Frontend solamente
.\scripts\deploy-module-9.ps1 dev:frontend

# Docker
.\scripts\deploy-module-9.ps1 docker:up
.\scripts\deploy-module-9.ps1 docker:logs
.\scripts\deploy-module-9.ps1 docker:down

# Testing
.\scripts\deploy-module-9.ps1 test

# Enviar evento de prueba
.\scripts\deploy-module-9.ps1 curl:test-event
```

✅ Un comando para todo
✅ No necesita recordar rutas o flags
✅ Colores para mejor legibilidad

---

### Opción 5️⃣: Scripts Automatizados (Linux/Mac)

**Bash:**
```bash
# Mismo conjunto de comandos que PowerShell
./scripts/deploy-module-9.sh dev
./scripts/deploy-module-9.sh docker:up
./scripts/deploy-module-9.sh test
```

---

## 🔥 Quick Start (3 pasos)

### Vía Docker (El más rápido)

```bash
# 1. Ir al directorio
cd C:\devspace\Contoso\Contoso\0 - Utils\azure-local

# 2. Levantar
docker compose -f docker-compose.module-9.yml up -d --build

# 3. Acceder
# Backend: http://localhost:4004/api/telemetry/status
# Frontend: http://localhost:5184
```

**Tiempo total:** ~2 minutos (primera vez)

---

### Vía Desarrollo Local (Mejor para desarrollo)

```bash
# Terminal 1
cd be-services\svc-telemetry
npm install && npm run dev

# Terminal 2
cd packages\mfe-telemetry
npm install && npm run dev

# 3. Acceder
# Backend: http://localhost:4004/api/telemetry/status
# Frontend: http://localhost:5184
```

**Tiempo total:** ~1 minuto

---

## 📋 Comandos Disponibles

| Comando | PowerShell | Bash | Descripción |
|---------|-----------|------|-------------|
| Desarrollo | `deploy-module-9.ps1 dev` | `deploy-module-9.sh dev` | 2 terminales con hot-reload |
| Backend Dev | `deploy-module-9.ps1 dev:backend` | `deploy-module-9.sh dev:backend` | Solo backend |
| Frontend Dev | `deploy-module-9.ps1 dev:frontend` | `deploy-module-9.sh dev:frontend` | Solo frontend |
| Build Docker | `deploy-module-9.ps1 docker:build` | `deploy-module-9.sh docker:build` | Compilar imágenes |
| Up Docker | `deploy-module-9.ps1 docker:up` | `deploy-module-9.sh docker:up` | Levantar servicios |
| Down Docker | `deploy-module-9.ps1 docker:down` | `deploy-module-9.sh docker:down` | Bajar servicios |
| Ver Logs | `deploy-module-9.ps1 docker:logs` | `deploy-module-9.sh docker:logs` | Logs en vivo |
| State | `deploy-module-9.ps1 docker:ps` | `deploy-module-9.sh docker:ps` | Ver estado servicios |
| Test | `deploy-module-9.ps1 test` | `deploy-module-9.sh test` | Compilar sin errores |
| Ver Status | `deploy-module-9.ps1 curl:status` | `deploy-module-9.sh curl:status` | Buffer status |
| Test Event | `deploy-module-9.ps1 curl:test-event` | `deploy-module-9.sh curl:test-event` | Enviar evento |

---

## 🏗️ Docker Architecture

```
┌─────────────────────────────────────────┐
│   docker-compose.module-9.yml           │
├─────────────────────────────────────────┤
│                                         │
│  ┌────────────────────────────────┐    │
│  │ svc-telemetry (puerto 4004)     │    │
│  │ ┌──────────────────────────┐    │    │
│  │ │ Node.js Alpine           │    │    │
│  │ │ NestJS + Express         │    │    │
│  │ │ Ring Buffer + Hot Config │    │    │
│  │ └──────────────────────────┘    │    │
│  │ Volumen: telemetry-data         │    │
│  │ Health: /api/telemetry/status   │    │
│  └────────────────────────────────┘    │
│                 ↓                       │
│  ┌────────────────────────────────┐    │
│  │ mfe-telemetry (puerto 5184)     │    │
│  │ ┌──────────────────────────┐    │    │
│  │ │ Node.js Alpine           │    │    │
│  │ │ http-server              │    │    │
│  │ │ Vite Build + React       │    │    │
│  │ │ 3-column UI              │    │    │
│  │ └──────────────────────────┘    │    │
│  │ Health: http://localhost:5184   │    │
│  └────────────────────────────────┘    │
│                                         │
│  Network: buswatch-module-9             │
│  Volumes: telemetry-data                │
└─────────────────────────────────────────┘
```

---

## 🔧 Configuración

### Variables de Entorno

**En docker-compose.module-9.yml:**
```yaml
environment:
  NODE_ENV: "production"
  PORT: "4004"
  BUSWATCH_DATA_DIR: /data
  VITE_TELEMETRY_API_URL: "http://svc-telemetry:4004"
```

### Archivo Config Persistente

`.buswatch-data/telemetry.config.json`:
```json
{
  "ringBufferSize": 10000,
  "flushIntervalMs": 100,
  "excludeServices": [],
  "connectionString": "..."
}
```

---

## 📊 Endpoints

| Endpoint | Método | Descripción |
|----------|--------|------------|
| `/v2/track` | POST | Ingestar telemetría |
| `/api/telemetry/status` | GET | Estado del buffer |
| `/api/telemetry/config` | GET/POST | Configuración |
| `/api/telemetry/events` | GET | Consultar eventos |
| `/api/telemetry/connection-string` | POST | Generar connection string |

---

## ✅ Verification Checklist

```bash
# 1. Backend compilado
docker compose -f docker-compose.module-9.yml build svc-telemetry
# ✅ Success

# 2. Frontend compilado
docker compose -f docker-compose.module-9.yml build mfe-telemetry
# ✅ Success

# 3. Servicios levantados
docker compose -f docker-compose.module-9.yml up -d
# ✅ svc-telemetry, mfe-telemetry running

# 4. Backend responde
curl http://localhost:4004/api/telemetry/status
# ✅ {"eventCount": 0, ...}

# 5. Frontend accesible
curl http://localhost:5184/
# ✅ HTML response

# 6. Enviar evento de prueba
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/json" \
  -d '{"time":"2024-01-15T10:30:45Z","iKey":"test",...}'
# ✅ 200 OK

# 7. Ver evento en frontend
# http://localhost:5184
# ✅ Event appears in center panel
```

---

## 🎯 Próximos Pasos

1. **Desarrollo Local:**
   - Ejecutar `npm run dev` en backend
   - Ejecutar `npm run dev` en frontend
   - Código hot-reload automático

2. **Testing en Docker:**
   - Ejecutar `docker compose -f docker-compose.module-9.yml up -d --build`
   - Verificar logs: `docker compose -f docker-compose.module-9.yml logs -f`
   - Enviar eventos de prueba

3. **Integración con Monorepo:**
   - Backend se agrega automáticamente con profile `telemetry`
   - Frontend se incluye en web build

4. **Troubleshooting:**
   - Ver `DEPLOYMENT-GUIDE.md` sección "Troubleshooting"
   - Usar scripts para debugging

---

## 📚 Documentación Completa

| Documento | Contenido |
|-----------|----------|
| **DEPLOYMENT-GUIDE.md** | ← **COMIENZA AQUÍ** |
| MODULE-9-SUMMARY.md | Resumen ejecutivo |
| MODULE-9-INTEGRATION.md | Plan de integración |
| MODULE-9-DELIVERY.md | Reporte de entrega |
| be-services/svc-telemetry/README.md | API backend |
| packages/mfe-telemetry/README.md | UI frontend |

---

## 🚀 TL;DR - 30 Segundos

```powershell
# Windows PowerShell
cd C:\devspace\Contoso\Contoso\0\ - Utils\azure-local
docker compose -f docker-compose.module-9.yml up -d --build
# Esperar 20 segundos
start http://localhost:5184
```

```bash
# Linux/Mac
cd azure-local
docker compose -f docker-compose.module-9.yml up -d --build
sleep 20
open http://localhost:5184
```

---

**🎉 Module 9 está 100% listo para deployment.**

**¿Necesitas ayuda?** Ver `DEPLOYMENT-GUIDE.md`
