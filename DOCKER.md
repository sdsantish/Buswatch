# 🐳 Buswatch Docker - Ecosistema Completo

## Resumen Rápido

Levanta **absolutamente todo** (infraestructura Azure + backend + 10 frontends) con un solo comando:

```bash
docker compose up -d --build
```

Luego abre: **http://localhost:5173** (Shell)

---

## 📋 Componentes Incluidos

### Infraestructura Azure (Emuladores)

| Servicio | Contenedor | Puerto | Descripción |
|----------|-----------|--------|-------------|
| **Azurite** | `buswatch-azurite` | 10000, 10001, 10002 | Blob, Queue, Table Storage |
| **SQL Server** | `buswatch-mssql` | (interno) | Requerido por Service Bus |
| **Service Bus** | `buswatch-service-bus` | 5672 (AMQP), 5300 (health) | Message broker |
| **PostgreSQL** | `buswatch-postgres` | 5432 | Relational database |

### Backend NestJS

| Servicio | Contenedor | Puerto |
|----------|-----------|--------|
| **API Gateway** | `buswatch-backend` | 4000 |
| Microservicios (en profile `microservices`) | `buswatch-*-svc` | 4001-4009 |

### Frontend (Shell + 9 MFEs)

| App | Contenedor | Puerto |
|-----|-----------|--------|
| Shell | `buswatch-shell` | 5173 |
| Service Bus | `buswatch-mfe-service-bus` | 5181 |
| Storage | `buswatch-mfe-storage` | 5182 |
| Functions | `buswatch-mfe-functions` | 5183 |
| Telemetry | `buswatch-mfe-telemetry` | 5184 |
| Gateway | `buswatch-mfe-gateway` | 5185 |
| Vault | `buswatch-mfe-vault` | 5186 |
| Postgres | `buswatch-mfe-postgres` | 5187 |
| Sandbox | `buswatch-mfe-sandbox` | 5188 |
| Infra | `buswatch-mfe-infra` | 5189 |

---

## 🚀 Uso Básico

### 1. Levantar Todo

```bash
# Compilar imágenes y arrancar contenedores
pnpm docker:up

# O directamente con Docker
docker compose up -d --build
```

**Tiempo:** ~3-5 minutos (primera vez)

### 2. Ver Logs

```bash
# Backend
pnpm docker:logs

# O todo
docker compose logs -f
```

### 3. Ver Estado

```bash
pnpm docker:ps
```

### 4. Bajar Todo

```bash
pnpm docker:down
```

---

## 🎯 Modos de Deployment

### Modo 1: Desarrollo Remoto (Default)

Levanta **infraestructura + backend + 10 frontends compilados en Docker**.

```bash
docker compose up -d --build
```

**Mejor para:**
- Integración end-to-end
- Testing de producción
- Demos

**URLs:**
- Shell: http://localhost:5173
- MFEs: http://localhost:5181-5189
- Backend: http://localhost:4000/api

---

### Modo 2: Desarrollo Local (Hot-Reload)

Levanta **solo infraestructura** (`Azurite`, `Service Bus`, `PostgreSQL`) y desarrolla con `pnpm dev`:

```bash
docker compose --profile infra-only up -d
```

Luego en otra terminal:

```bash
pnpm dev
```

**Mejor para:**
- Desarrollo activo con hot-reload
- Debugging
- Cambios frecuentes

---

### Modo 3: Microservicios Desagregados

Levanta **infraestructura + backend como API Gateway + 9 microservicios independientes** en puertos `4001-4009`:

```bash
docker compose --profile microservices up -d --build
```

**Mejor para:**
- Testing de comunicación entre servicios
- Simulación de producción
- Load balancing

---

## 📁 Volúmenes Persistentes

Los datos sobreviven a `docker compose down`:

```
buswatch-data/        → Configuraciones en caliente (.buswatch-data/)
postgres-data/        → Base de datos PostgreSQL
azurite-data/         → Blob/Queue/Table storage
mssql-data/           → SQL Server data (Service Bus)
```

### Limpiar Volúmenes

```bash
pnpm docker:clean    # Baja y elimina volúmenes
# O
docker compose down -v
```

---

## 🌐 Network Discovery

Dentro de la red `buswatch-net`, los servicios se descubren automáticamente:

```
buswatch-azurite:10000      (Blob)
buswatch-service-bus:5672   (AMQP)
buswatch-postgres:5432      (SQL)
buswatch-backend:4000       (API Gateway)
buswatch-shell:80           (Frontend)
```

**Desde el host:** `localhost:puerto`  
**Desde containers:** `hostname:puerto`

---

## 🔧 Configuración

### Variables de Entorno

Editar `.env.docker`:

```env
MSSQL_SA_PASSWORD=BusWatchLocal_123!
POSTGRES_USER=buswatch
POSTGRES_PASSWORD=buswatch
NODE_ENV=development
LOG_LEVEL=debug
```

### Auto-Seeding

En el primer arranque de `buswatch-backend`, el script `/docker-entrypoint.sh` siembra automáticamente:

- `gateway.config.json` — Rutas de API
- `vault.config.json` — Secretos
- `postgres.config.json` — Conexiones DB
- `servicebus.config.json` — Topología
- `infra.config.json` — Docker Orchestrator
- `sandbox.config.json` — Mocks
- `telemetry.config.json` — Ring Buffer

Estos archivos viven en `/data` (volumen `buswatch-data`) y pueden editarse en caliente sin reiniciar.

---

## ✅ Health Checks

Cada servicio tiene un health check automático:

```bash
docker compose ps
```

**Estados esperados:**
```
buswatch-azurite      running  ✅
buswatch-mssql        running  ✅
buswatch-service-bus  running  ✅
buswatch-postgres     running  ✅
buswatch-backend      running  ✅
buswatch-shell        running  ✅
buswatch-mfe-*        running  ✅
```

---

## 🔍 Troubleshooting

### Backend no levanta

```bash
# Ver logs
docker compose logs buswatch-backend

# Verificar health
curl http://localhost:4000/api/health
```

**Causas comunes:**
- Service Bus no está listo (SQL Server tarda ~30s)
- Puerto 4000 en uso
- Compilación falló

### Frontend no carga

```bash
# Ver logs
docker compose logs buswatch-shell

# Verificar
curl http://localhost:5173
```

**Causas comunes:**
- Backend no accesible (wait for `buswatch-backend:4000`)
- Build incompleto

### Volumen no persiste

```bash
# Verificar volúmenes
docker volume ls

# Inspeccionar
docker volume inspect buswatch_buswatch-data
```

### Docker socket no accesible

```bash
# Verificar permisos
ls -la /var/run/docker.sock

# En WSL2
sudo usermod -aG docker $USER
```

---

## 📊 Arquitectura

```
                 ┌─────────────────────────────┐
                 │   buswatch-net (bridge)     │
                 ├─────────────────────────────┤
                 │                             │
    ┌────────────┼────────────┐                │
    │            │            │                │
┌───────────┐┌──────────┐┌──────────┐         │
│ Azurite   ││MSSQL Edge││Service   │         │
│ (10000-10002)││       ││Bus (5672)│         │
└───────────┘└──────────┘└──────────┘         │
              │                                │
         ┌────▼─────────────┐                 │
         │ buswatch-backend │                 │
         │  (api-gateway)   │                 │
         │    PORT 4000     │                 │
         └────┬─────────────┘                 │
              │                                │
    ┌─────────┼─────────┬──────────┐         │
    │         │         │          │          │
┌───────┐ ┌───────┐ ┌───────┐ ┌──────────┐  │
│Shell  │ │MFE-1  │ │MFE-2  │ │MFE-N ...│  │
│:5173  │ │:5181  │ │:5182  │ │:5189     │  │
└───────┘ └───────┘ └───────┘ └──────────┘  │
                                             │
└─────────────────────────────────────────────┘
```

---

## 🎓 Scripts Prácticos

| Script | Comando | Descripción |
|--------|---------|-------------|
| Levantar | `pnpm docker:up` | Todo con build |
| Bajar | `pnpm docker:down` | Bajar sin limpiar volúmenes |
| Logs | `pnpm docker:logs` | Backend logs en vivo |
| Estado | `pnpm docker:ps` | Estado de servicios |
| Solo Infra | `pnpm docker:infra` | Infra para desarrollo local |
| Limpiar | `pnpm docker:clean` | Bajar y eliminar volúmenes |

---

## 📝 Dockerfile Strategy

### Backend: Multi-stage

**Etapa 1 (Build):**
- Node.js 24 Alpine
- Instala pnpm
- Compila `api-gateway` + `svc-*`

**Etapa 2 (Production):**
- Copia solo `node_modules` + `dist`
- Ejecuta con `tini` (graceful shutdown)
- Entrada: `/docker-entrypoint.sh` (auto-seed)

**Resultado:** ~500 MB por imagen

### Frontend: Multi-stage Parametrizable

**Etapa 1 (Build):**
- Compila `@buswatch/${APP_NAME}` con Vite

**Etapa 2 (Production):**
- Nginx Alpine (~15 MB)
- Sirve dist
- CORS habilitado para `remoteEntry.js`

**Resultado:** ~15 MB por imagen

---

## 🔐 Secrets & Configuration

**En desarrollo local:**
- Credenciales en `.env.docker` (ignorado en git)
- Service Bus key vacía (`SAS_KEY_VALUE`)
- SQL password por defecto (`BusWatchLocal_123!`)

**En CI/CD:**
- Reemplazar valores en `docker-compose.yml` durante build
- O inyectar con `-e` / `--env-file`

---

## 🚦 Próximos Pasos

1. **Levantar:** `pnpm docker:up`
2. **Esperar:** ~3-5 minutos (builds)
3. **Verificar:** `pnpm docker:ps`
4. **Acceder:** http://localhost:5173
5. **Explorar:** Navega por el shell y MFEs
6. **Ver logs:** `pnpm docker:logs`

---

## 📚 Referencias

- [docker-compose.yml](./docker-compose.yml) — Configuración completa
- [docker/Dockerfile.backend](./docker/Dockerfile.backend) — Backend multistage
- [docker/Dockerfile.frontend](./docker/Dockerfile.frontend) — Frontend parametrizable
- [docker-entrypoint.sh](./docker-entrypoint.sh) — Script de inicialización
- [.env.docker.example](./.env.docker.example) — Variables de entorno

---

**¡Todo listo para levantar con Docker!**

```bash
pnpm docker:up
```
