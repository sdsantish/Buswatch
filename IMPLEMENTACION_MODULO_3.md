# Módulo 3: Azure Functions Admin (@buswatch/mfe-functions)

## Resumen Ejecutivo

Se ha construido el **Módulo 3 (Azure Functions Admin)** siguiendo estrictamente la **MFE Blueprint Rule**, como un paquete remoto independiente en `packages/mfe-functions` (@buswatch/mfe-functions) expuesto vía Module Federation en puerto 5183 (ruta `/functions), conectado a @buswatch/shared-sdk y aplicando **cero UI placebo**.

## Componentes Frontend (MFE)

### Paquete: `packages/mfe-functions`

Configuración Module Federation completa con:
- **Vite Config**: Expone `./App` con singletons de React, React-DOM y @buswatch/shared-sdk
- **TypeScript**: Extiende `tsconfig.base.json`, strict mode
- **Tailwind CSS**: Utiliza preset compartido del SDK con diseño coherente
- **Standalone Mode**: Funciona como MFE en el Shell o standalone para dev/testing

### Interfaz de 3 Columnas

#### Columna Izquierda: HostList
- Lista de Function Hosts registrados (nombre, host:port)
- Modal para agregar nuevos hosts (nombre, host, port, master key opcional, docker container name opcional)
- Botones edit/delete por host
- Selección de host activo (highlight visual)
- Persistencia en localStorage (`buswatch.function-hosts`)

#### Columna Central: ControlPanel
- **Header**: Nombre del host, URL base, estado (Running/Offline), versión runtime, uptime
- **Health Polling**: Consulta `GET /admin/host/status` cada 5 segundos
- **Función List**: Dinámico de `GET /admin/functions`
- **Search/Filter**: Por nombre o tipo de trigger
- **Badges de Trigger**: Timer, HTTP, ServiceBus, Queue, Blob, EventGrid con colores distintos
- **Botones Contextuales**: 
  - Timer: "Trigger Now" → POST `/admin/functions/{name}`
  - HTTP: "Load in Runner" → pasa a Invoker
  - ServiceBus/Blob: "Open in Service Bus"/"Open in Storage" → cross-navigation con `useBreadcrumb`

#### Columna Derecha: Invoker
- **Payload Editor**: Textarea JSON con botón "Format JSON"
- **Execute Button**: Invoca función HTTP o timer con timeout configurable (2000ms)
- **Response Inspector**: 
  - Status code, response time (ms)
  - Headers response
  - Body formateado (JSON o text)
  - Copy to clipboard
- **Session History**: Tabla cronológica de invocaciones en sesión (Hora, Host, Función, Status Code, Duration)
  - Click para copiar JSON
  - Botón Clear

### Servicios Frontend

**`functionsAdminService.ts`**: Cliente HTTP con timeout y manejo de errores
- `getHostStatus(config)` → POST `/api/functions/host-status`
- `getFunctions(config)` → POST `/api/functions/functions`
- `invokeFunctionTimer(config, functionName)` → POST `/api/functions/invoke-timer`
- `invokeHttpFunction(config, functionName, method, payload)` → POST `/api/functions/invoke-http`
- `startContainer(dockerContainerName)` → POST `/api/functions/start-container`

### Integración SDK

- **useBreadcrumb('functions', items)**: Publica breadcrumb al Shell (nombre del host seleccionado)
- **createStandaloneProps('functions')**: Props para standalone mode
- **StandaloneHarness**: Renderizado isolado para dev

## Componentes Backend (NestJS)

### Paquete: `be-services/svc-functions`

Microservicio NestJS independiente con arquitectura modular:

#### Servicios

**FunctionsAdminService** (Proxy)
- Consulta endpoints reales de Azure Functions Core Tools (`http://localhost:port/admin/*`)
- Timeout configurable (2000ms)
- Manejo de errores con estados Offline
- Parsing de respuestas JSON y text
- Headers transparentes (x-functions-key si aplica)

**HotConfigService** (Configuración en Caliente)
- Persist en `/data/functions.config.json` (o `$BUSWATCH_DATA_DIR`)
- CRUD: load, add, update, delete
- Interfaz `FunctionHostConfigFile` con id, name, host, port, masterKey, dockerContainerName
- Sin código tocado en cambios: configuración dinámica pura

**DockerOrchestratorService** (Orquestación de Contenedores)
- `ensureContainerRunning(containerName)`: Inicia contenedor si está offline
- `stopContainer(containerName)`: Para un contenedor
- Integración con Docker socket para control del ciclo de vida

#### Controlador

**FunctionsController** (`@Controller('api/functions')`)
- POST `/host-status` → FunctionsAdminService
- POST `/functions` → Lista dinámico
- POST `/invoke-timer` → Trigger timer function
- POST `/invoke-http` → Ejecuta HTTP function
- POST `/start-container` → Docker start
- GET `/config` → Carga config persistida
- POST `/config/add` → Agrega host
- POST `/config/update` → Actualiza host
- POST `/config/delete` → Elimina host

#### Módulo

**FunctionsModule**: Exporta servicios y controlador
- Inyectable en `api-gateway`
- Registrado en `DOMAINS` list
- Room WebSocket: `'functions'` (para push de cambios de estado)

#### Integración Gateway

- Importado en `api-gateway/src/app.module.ts`
- Puerto de desarrollo: 4003
- Ruta en monorepo: `be-services/svc-functions`
- Scripts: `dev:functions`, `build:functions`

## Características Implementadas

✅ **MFE Blueprint Completo**
- Paquete remoto independiente con Vite Module Federation
- Consumo de SDK (@buswatch/shared-sdk)
- Standalone + Shell mode
- Persistencia en localStorage con workspace export/import

✅ **UI Cero Placebo**
- Todos los datos vienen de endpoints reales
- Status polling a runtime Azure Functions
- Invocación real de funciones con timeout configurable
- Error handling transparente (Offline state)
- Histórico de ejecuciones real

✅ **Parametrización en Caliente (HotConfigService)**
- Registro dinámico de múltiples Function Apps desde UI
- Persistido en `.buswatch-data/functions.config.json`
- Sin reinicio necesario
- Accesible vía API REST

✅ **Orquestación Docker (DockerOrchestratorService)**
- Botón "Start Container" en tarjeta si tiene `dockerContainerName` configurado
- Llamada a `ensureContainerRunning()` tras bambalinas
- Falla silenciosa con error notification

✅ **Admin Proxy & Health (room: functions)**
- Proxy transparente a `/admin/*` con timeout cortos (2000ms)
- Push de cambios de estado (Running ↔ Offline)
- Disparo manual de Timers (POST `/admin/functions/{name}`)
- HTTP runner con editor JSON

✅ **Especificaciones Cumplidas**
- Configuración por documento `configuracion-function.md`
- Integración con @buswatch/shared-sdk para breadcrumb, toast, navigate
- Cross-navigation a tópicos/contenedores con `bus.navigate()`
- WebSocket health updates y session-scoped history

✅ **Commits Sin CoAuth**
- 13 commits granulares por componente
- Cada feature con su propio commit
- Integración al gateway como commit separado
- Documentación incluida

## Verificación

Todos los componentes compilan exitosamente:
```bash
# Frontend
pnpm --filter "@buswatch/mfe-functions" typecheck  ✓
pnpm --filter "@buswatch/mfe-functions" build      ✓

# Backend
pnpm --filter "@buswatch/be-services" typecheck    ✓
pnpm --filter "@buswatch/be-services" build:functions ✓
```

## Siguientes Pasos

Para usar el módulo en desarrollo:

```bash
# Terminal 1: Gateway + API
cd C:\devspace\Contoso\Contoso\0 - Utils\azure-local
pnpm --filter @buswatch/be-services dev

# Terminal 2: Frontend Dev
pnpm --filter @buswatch/mfe-functions dev

# Terminal 3: Shell (en localhost:5173)
pnpm --filter @buswatch/shell dev
```

Accede a http://localhost:5173 y abre Functions desde la barra lateral. Registra un Azure Functions Host (ej. localhost:7071) y verás las funciones detectadas automáticamente.
