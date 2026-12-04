# azure-local · Buswatch

[![English](https://img.shields.io/badge/lang-English-6E7681?style=for-the-badge)](README.md) [![Español](https://img.shields.io/badge/idioma-Espa%C3%B1ol-1F6FEB?style=for-the-badge)](README.es.md)

> **Consola local para los emuladores de Azure** · Service Bus, Storage, Functions, Application Insights, Entra ID/APIM, Key Vault, bases de datos, mocks externos, Docker y Container Apps en un solo lugar

![Node](https://img.shields.io/badge/Node-%E2%89%A522-339933) ![pnpm](https://img.shields.io/badge/pnpm-12-F69220) ![React](https://img.shields.io/badge/React-19-61DAFB) ![Vite](https://img.shields.io/badge/Vite-8%20%C2%B7%20Module%20Federation-646CFF) ![NestJS](https://img.shields.io/badge/NestJS-12-E0234E) ![Docker](https://img.shields.io/badge/Docker-Compose%20%C2%B7%20WSL-2496ED) ![Módulos](https://img.shields.io/badge/m%C3%B3dulos-10-0F766E)

Buswatch levanta en la máquina del desarrollador las piezas de Azure que necesita un microservicio y da una sola consola para inspeccionarlas y operarlas. Buswatch:

- arranca los **emuladores oficiales** (Service Bus + SQL Server, Azurite, PostgreSQL y, opcionalmente, MySQL) en Docker, y también bajo demanda desde la UI (**Spin up**);
- **emula dentro de su backend los servicios que no tienen emulador oficial**: Entra ID (OIDC, JWT RS256, identidades administradas), APIM con políticas, Key Vault y App Configuration, ingesta de Application Insights y OTLP, y mocks de APIs externas;
- ejecuta tus **Function Apps** con Core Tools y tus **Container Apps** como réplicas de Docker, y les configura identidad, secretos y telemetría;
- mantiene los mismos contratos que Azure (formatos de los SDK, códigos de error, forma de los `401`/`403`), así que **tu código no cambia**: solo cambian los endpoints de tu configuración local;
- aplica cualquier ajuste **sin reiniciar** (configuración en caliente) y envía cada cambio a la UI por un único Hub de WebSocket.

Es un monorepo de pnpm: un **App Shell** con **un microfrontend por servicio de Azure** y un **backend** NestJS con un servicio por módulo.

---

## Contenido

1. [Documentación de arquitectura](#documentación-de-arquitectura)
2. [Vista general](#vista-general)
3. [Módulos](#módulos)
4. [Estructura del repositorio](#estructura-del-repositorio)
5. [Requisitos](#requisitos)
6. [Ejecución](#ejecución)
7. [Endpoints para tus servicios](#endpoints-para-tus-servicios)
8. [Identidades administradas y RBAC](#identidades-administradas-y-rbac)
9. [Configuración en caliente y tiempo real](#configuración-en-caliente-y-tiempo-real)
10. [Despliegue split](#despliegue-split-otros-ambientes)
11. [Build y pruebas](#build-y-pruebas)
12. [Shell y contratos](#shell-y-contratos)
13. [Agregar un módulo](#agregar-un-módulo)
14. [Comportamiento de los emuladores](#comportamiento-de-los-emuladores)
15. [Pendientes conocidos](#pendientes-conocidos)
16. [Anexo: diagramas](#anexo-diagramas)

---

## Documentación de arquitectura

| Documento | Contenido |
|---|---|
| [**docs/diagrams/**](docs/diagrams/README.md) | Diagramas como código (Mermaid): contexto, contenedores, dependencias entre módulos, despliegue local y split, ciclos de vida y 13 diagramas de secuencia. Fuentes: [`architecture-diagrams.md`](docs/diagrams/architecture-diagrams.md) y [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md). Los diagramas están en inglés. |
| [**docs/diagrams/archify/**](docs/diagrams/README.md#interactive-archify) | Vistas interactivas (Archify): [arquitectura](docs/diagrams/archify/buswatch.architecture.html), [llamada a APIM](docs/diagrams/archify/apim-request.sequence.html) e [ingesta de telemetría](docs/diagrams/archify/telemetry-ingestion.sequence.html). Se abren en el navegador. |
| [`be-services/README.md`](be-services/README.md) | Backend: proyectos y puertos, configuración en caliente, orquestación de Docker, Hub de WebSocket y sus eventos, rutas de Storage en detalle. |
| `packages/mfe-<id>/README.md`, `be-services/svc-<id>/README.md` | Un README por módulo, front y back. |
| [`AGENTS.md`](AGENTS.md) | Guía para agentes de código y reglas para construir módulos: blueprint de MFE, regla de backend, cero UI placebo, sistema de diseño, convenciones. `CLAUDE.md`, `GEMINI.md` y `.github/copilot-instructions.md` apuntan a ella. |

---

## Vista general

```mermaid
flowchart LR
    DEV(["Desarrollador<br/>navegador"])
    APPS(["Tus servicios<br/>Functions · listeners · managers"])

    subgraph BW["Buswatch"]
        SHELL["Shell :5173<br/>10 microfrontends"]
        subgraph BE["api-gateway :4000"]
            DOM["10 módulos de dominio<br/>+ Hub de WebSocket"]
            EMUL["APIs de Azure emuladas<br/>/entra /apim /msi /kv /appconfig<br/>/ai /otlp /mock"]
            PX["Proxies RBAC (HTTPS)<br/>Blob :10100 · Queue :10101 · Key Vault :10102"]
        end
        DATA[(".buswatch-data<br/>config · estado · tls")]
    end

    subgraph DK["Docker Engine (Windows o WSL)"]
        SB[["Emulador de Service Bus<br/>:5672 · :5300"]]
        SQL[("SQL Server :1433")]
        AZ[("Azurite<br/>:10000-10002")]
        PG[("PostgreSQL :5432<br/>MySQL :3306")]
        ACA["Réplicas de Container Apps<br/>buswatch-aca-&lt;env&gt;"]
    end

    DEV -->|HTTP| SHELL
    SHELL -->|/api · Socket.IO| DOM
    DOM --> DATA
    DOM -->|AMQP · administración| SB
    SB --> SQL
    DOM -->|REST de Blob| AZ
    DOM -->|SQL · Liquibase| PG
    DOM -->|"API de Docker / wsl -- docker"| ACA
    APPS -->|AMQP| SB
    APPS -->|"token · telemetría · secretos · mocks"| EMUL
    APPS -->|bearer de identidad administrada| PX
    PX -->|llamadas permitidas| AZ
```

> Resumen del [contexto](docs/diagrams/context.mmd), los [contenedores](docs/diagrams/containers.mmd) y el [despliegue local](docs/diagrams/deployment-local.mmd). Versión interactiva con vistas guiadas: [`buswatch.architecture.html`](docs/diagrams/archify/buswatch.architecture.html), a partir de [`buswatch.architecture.json`](docs/diagrams/archify/buswatch.architecture.json), generada con [Archify](https://github.com/tt-a1i/archify).

### Ruta de una petición desde la UI hasta un emulador

1. El shell enruta `/<módulo>?<parámetros>` al módulo y lo monta detrás de un error boundary ([SD-01](docs/diagrams/sequence-diagrams/sd-01-shell-startup.mmd)).
2. El módulo llama a `/api/<id>/…` con `apiFetch`. Vite reenvía `/api` y `/socket.io` al backend.
3. El api-gateway pasa la llamada al módulo de dominio. Sus DTO son clases de `class-validator` (whitelist + forbidNonWhitelisted).
4. El servicio de dominio usa el cliente que construye su `HotConfigService`: pool AMQP, `BlobServiceClient`, pool de `pg` o Docker.
5. Cada cambio se emite a la sala del módulo y llega a todas las vistas abiertas ([SD-02](docs/diagrams/sequence-diagrams/sd-02-realtime-rooms.mmd)).

---

## Módulos

El registro está en [`packages/shared-sdk/remotes.json`](packages/shared-sdk/remotes.json): una entrada por módulo con su paquete, ruta, puerto, categoría e ícono. El shell, los presets de Vite y los scripts lo leen.

| Módulo | Ruta | Remote | Backend | Qué hace |
|---|---|---|---|---|
| Service Bus | `/service-bus` | 5181 | svc-service-bus :4001 | Colas, tópicos y suscripciones sobre el emulador oficial: crear y borrar (se guarda en `config.json`), peek, receive & delete, purge, borrar un mensaje, DLQ con motivos, replay y resubmit, compositor con propiedades, live tail |
| Storage | `/storage` | 5182 | svc-storage :4002 | Containers de Azurite, jerarquía virtual, subida en streaming, vista previa de JSON/CSV/texto/imágenes, metadatos, SAS, proxy RBAC HTTPS con registro de llamadas |
| Functions | `/functions` | 5183 | svc-functions :4003 | Function Apps locales con Core Tools (build, start, stop, logs, settings por capas con referencias a Key Vault) y hosts remotos: triggers, "Trigger now", runner HTTP |
| Telemetry | `/telemetry` | 5184 | svc-telemetry :4004 | Receptor de Application Insights (`/v2/track`) y OTLP/HTTP (`/v1/traces`, `/v1/logs`), remitente por app, stream en vivo agrupado por remitente u operación, correlador de trazas |
| Identity & Gateway | `/gateway` | 5185 | svc-gateway :4005 | Entra ID local (OIDC, JWKS, RS256, client_credentials), app registrations, identidades administradas, asignaciones de roles, proxy APIM con suscripciones, JWT y políticas de cabeceras |
| Key Vault | `/vault` | 5186 | svc-vault :4006 | Secretos y feature flags por label, emulación del REST de Key Vault y App Configuration, exportación a `.env` / `local.settings.json` / YAML |
| Databases | `/postgres` | 5187 | svc-postgres :4007 | PostgreSQL, SQL Server y MySQL: conexiones, explorador, edición de filas, diseñador de tablas, editor SQL con presets, Liquibase |
| Sandbox | `/sandbox` | 5188 | svc-sandbox :4008 | Mocks de APIs externas con escenarios, latencia, conexiones cortadas, plantillas y callbacks; cliente HTTP con colecciones y entornos |
| Infrastructure | `/infra` | 5189 | svc-infra :4009 | Contenedores de Docker por stack de Compose, CPU/RAM, logs, variables, redes y montajes, start/stop/restart |
| Container Apps | `/container-apps` | 5190 | svc-container-apps :4010 | Environments (redes de Docker), revisiones inmutables con rollback, escala 0–N, ingress, secretos de Key Vault, identidad, OTLP, logs en vivo. Los Dockerfile generados copian una carpeta `local-files/` (junto al archivo de variables) a `/buswatch/files/` |

---

## Estructura del repositorio

```
azure-local/
├── packages/                     frontend (workspace de pnpm)
│   ├── shared-sdk/               @buswatch/shared-sdk: contratos, bus de eventos, registro, cliente de tiempo real,
│   │                             tokens, UI, presets de Vite/Tailwind, remotes.json
│   ├── shell/                    @buswatch/shell: host :5173 (barra de actividad, cabecera, paleta, workspace)
│   └── mfe-<id>/                 @buswatch/mfe-<id>: un remote por módulo (5181–5190)
├── be-services/                  @buswatch/be-services: monorepo NestJS
│   ├── api-gateway/              :4000, todos los dominios + Hub de WebSocket
│   ├── shared-backend/           HotConfigService, DockerOrchestratorService, Hub, bootstrapService
│   └── svc-<id>/                 un servicio por módulo (:4001–4010), desplegable por separado
├── docker/                       Dockerfiles, plantilla y configuración del edge de nginx, datos semilla, init de Postgres
├── docs/diagrams/                diagramas Mermaid y vistas de Archify
├── scripts/                      dev, wrapper de docker (con WSL), build-web, gen-split
├── docker-compose.yml            local: emuladores + backend + web
├── docker-compose.split.yml      otros ambientes: un contenedor por servicio y por MFE
├── config.example.json           topología vacía de Service Bus cuando no existe config.json
└── AGENTS.md                     guía de agentes y reglas de los módulos (CLAUDE.md, GEMINI.md, Copilot apuntan aquí)
```

---

## Requisitos

- Node.js 22+ y pnpm 12 (`npm i -g pnpm@12`).
- Docker Engine con Compose. Puede correr dentro de WSL: si la API de Docker no responde desde Windows, el backend y `pnpm docker:*` usan `wsl -- docker`.
- Opcional: `config.json` con tu topología de Service Bus (formato UserConfig, ignorado por git). Sin él se usa `config.example.json`. El emulador solo lo lee al arrancar.
- Para las Function Apps locales: Azure Functions Core Tools 4 y el runtime de cada app (JDK y Maven, Node o .NET).

---

## Ejecución

En local, Buswatch es **un backend y un frontend**: el api-gateway monta todos los dominios y el shell empaqueta los 10 módulos. Separarlo en un contenedor por servicio es solo para [otros ambientes](#despliegue-split-otros-ambientes).

**Con Node (desarrollo, hot reload):**

```bash
pnpm dev
```

Es el único comando que necesita un clon nuevo:

1. ejecuta `pnpm install` si falta `node_modules`;
2. arranca los emuladores en Docker (Azurite, Service Bus + SQL Server, PostgreSQL). Se salta los que ya responden en su puerto (por ejemplo tu propio Azurite). Sin Docker arranca igual, y cada módulo muestra **Spin up**;
3. levanta el backend (<http://localhost:4000>) y el frontend (<http://localhost:5173>) con hot reload. Ctrl+C detiene los dos.

**Solo con Docker (sin Node):**

```bash
docker compose up -d --build      # o: pnpm docker:up
```

Arranca los emuladores más `buswatch-backend` (:4000) y `buswatch-web` (:5173). El primer arranque carga una demo que funciona:
- `GET /mock/demo/hello/:name` en el Sandbox, con tres escenarios;
- el mismo mock publicado en APIM en `/apim/demo/*`.

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Emuladores + backend + frontend |
| `pnpm dev:app` | Solo backend + frontend, sin Docker |
| `pnpm dev:infra` | Solo los emuladores |
| `pnpm dev:back` / `pnpm dev:front` | Solo uno de los dos procesos |
| `pnpm docker:up` / `docker:down` / `docker:logs` / `docker:ps` | Todo en Docker |
| `pnpm dev:federated`, `pnpm dev:focus` | Pruebas de Module Federation: cada remote en su puerto |
| `pnpm --filter @buswatch/mfe-<id> dev` | Un módulo aislado (reenvía `/api` a `BACKEND_URL`, por defecto `:4000`) |

Los ajustes opcionales van en `.env.docker` (copia de `.env.docker.example`); lo leen `pnpm dev` y `pnpm docker:*`.

- **Topología de Service Bus**: se usa `config.json` de la raíz si existe; si no, `config.example.json`. El emulador y el backend leen el mismo archivo.
- **Datos de Azurite**: `AZURITE_VOLUME` reutiliza un volumen existente (por ejemplo `azurite_azurite-data` de otro compose de Azurite).

> En desarrollo el backend corre en modo watch: un cambio en `be-services/` lo reinicia, y las Function Apps locales se detienen con él (ver [Pendientes conocidos](#pendientes-conocidos)). Las Container Apps siguen corriendo.

---

## Endpoints para tus servicios

El backend (`:4000`) expone las superficies de Azure emuladas, para que tus microservicios locales apunten a ellas.

| Necesidad | Configura tu app con |
|---|---|
| Application Insights | `APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://localhost:4000/ai/;LiveEndpoint=http://localhost:4000/live/` |
| OpenTelemetry (OTLP/HTTP) | `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4000` con `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` (los exportadores agregan `/v1/traces` y `/v1/logs`) |
| Token / JWKS de Entra ID | `http://localhost:4000/entra/buswatch-local/oauth2/v2.0/token`, discovery en `…/v2.0/.well-known/openid-configuration` |
| Identidad administrada | `IDENTITY_ENDPOINT=http://localhost:4000/msi/token` + `IDENTITY_HEADER` (se muestra en Identity & Gateway) |
| APIM | `http://localhost:4000/apim/{prefix}/…` o `https://localhost:10443/apim/{prefix}/…` (CA local) |
| Mock de API externa | `http://localhost:4000/mock/{namespace}/…` |
| Key Vault / App Configuration | `GET /kv/secrets/{name}?label=…`, `GET /appconfig/kv/{key}?label=…`; SDK de Key Vault con identidad administrada: `https://vault.localtest.me:10102/` |
| Service Bus / Azurite / PostgreSQL | Los emuladores directamente: `localhost:5672`, `localhost:10000`, `localhost:5432` |

Desde un contenedor usa `host.docker.internal:4000` (o `buswatch-backend:4000` dentro de `buswatch-net`) y ajusta el issuer o la URL pública base en los Settings del módulo.

**Lo que Buswatch configura por ti.** Las Function Apps que arrancas desde **Functions → Local apps** y las Container Apps reciben estas variables automáticamente, salvo que la app defina las suyas:

| Variable | Function Apps | Container Apps |
|---|---|---|
| Telemetría | `APPLICATIONINSIGHTS_CONNECTION_STRING` con su propia ruta `…/ai/app/<nombre>/`, agente Java activo | `OTEL_EXPORTER_OTLP_ENDPOINT` (y los nombres de Quarkus) con su propia ruta `…/otlp/app/<nombre>` |
| Identidad | `IDENTITY_ENDPOINT`, `IDENTITY_HEADER`, confianza en la CA local (truststore en `JAVA_TOOL_OPTIONS` o `NODE_EXTRA_CA_CERTS`) | `IDENTITY_ENDPOINT`, `IDENTITY_HEADER` |
| Secretos | Referencias a Key Vault resueltas contra el Key Vault de Buswatch | `secretref:` y referencias a Key Vault resueltas contra el Key Vault de Buswatch |

Con la ruta por app, Telemetry muestra la app como remitente de cada item, aunque el SDK no informe un nombre de rol ([SD-07](docs/diagrams/sequence-diagrams/sd-07-telemetry-ingestion.mmd)).

---

## Identidades administradas y RBAC

Funciona como en Azure: la app usa `ManagedIdentityCredential` con un clientId y solo accede a lo que sus roles permiten. El código no cambia ([SD-09](docs/diagrams/sequence-diagrams/sd-09-managed-identity-rbac.mmd)).

1. En **Identity & Gateway → Managed identities**, crea una identidad asignada por el usuario. Con **+ Storage role** dale un rol (por ejemplo *Storage Blob Data Contributor* sobre un container, o `*` para toda la cuenta). Las app registrations también pueden tener roles.
2. Apunta la URL de la cuenta de la app al proxy RBAC HTTPS: `https://localhost:10100/devstoreaccount1` (Blob) o `https://localhost:10101/devstoreaccount1` (Queue). Configura el client_id de la identidad (por ejemplo `STORAGE_MI_CLIENT_ID`).
3. Las Function Apps arrancadas desde Buswatch reciben automáticamente las variables de identidad y la confianza en la CA. Para una app arrancada por fuera, copia las variables de la identidad desde su fila y confía en `.buswatch-data/tls/ca.pem`.

El proxy comprueba el token (tenant local, audiencia `https://storage.azure.com`) y el rol en cada petición. Devuelve los mismos errores `401` / `403 AuthorizationPermissionMismatch` que Azure. Los cambios de roles se aplican en 2 segundos. **Storage → RBAC proxy** muestra cada llamada: quién la hizo, qué acción necesitaba y qué rol la permitió o la negó.

- **Por qué HTTPS**: los SDK de Azure no envían tokens bearer por HTTP sin cifrar.
- La UI de Buswatch y `UseDevelopmentStorage=true` siguen llegando a Azurite directamente con la clave de la cuenta; solo el proxy aplica los roles.
- **Key Vault** funciona igual: apunta `SecretClient` a `https://vault.localtest.me:10102/` y dale a la identidad *Key Vault Secrets User* sobre el secreto (o `*`). Para reutilizar un clientId de Azure, indícalo al crear la identidad.
- **Los roles de Service Bus no se aplican.** Las apps hablan AMQP directo con el emulador, que solo acepta SAS; aplicar roles ahí requeriría un proxy AMQP.

---

## Configuración en caliente y tiempo real

| Mecanismo | Detalle |
|---|---|
| Configuración en caliente | Cada módulo del backend extiende `HotConfigService<T>`. Los valores por defecto salen de variables de entorno; los guardados viven en `.buswatch-data/<módulo>.config.json` (escritura atómica). `GET/POST/DELETE /api/<módulo>/config`. La recarga reconstruye los clientes sin reiniciar y **revierte** archivo, estado y clientes si falla ([SD-03](docs/diagrams/sequence-diagrams/sd-03-hot-config.mmd)). Cada módulo tiene un botón **Settings**. |
| Spin Up | `DockerOrchestratorService.ensureStack` arranca los contenedores existentes, crea los que faltan o ejecuta Compose, y espera a una sonda HTTP de disponibilidad ([SD-04](docs/diagrams/sequence-diagrams/sd-04-spin-up.mmd)). |
| Hub de WebSocket | Un servidor Socket.IO por proceso; salas `sb`, `storage`, `functions`, `telemetry`, `gateway`, `vault`, `postgres`, `sandbox`, `infra`, `container-apps`. Los eventos están tipados en `shared-sdk/src/realtime.ts`; la lista completa está en [`be-services/README.md`](be-services/README.md#websocket-hub). |
| Estado | `.buswatch-data/` (`BUSWATCH_DATA_DIR`): configuración de los módulos, estado de Gateway, Vault, Sandbox, Postgres, Container Apps y Functions, CA local y certificados (`tls/`). |

---

## Despliegue split (otros ambientes)

```bash
docker compose -f docker-compose.yml -f docker-compose.split.yml up -d --build   # o: pnpm docker:split
```

`docker-compose.split.yml` se aplica sobre el archivo local. Mantiene los emuladores y cambia el backend y el web únicos por despliegues independientes detrás de un edge, en <http://localhost:8080> (`BUSWATCH_EDGE_PORT`) ([diagrama](docs/diagrams/deployment-split.mmd)):

| Contenedor | Rol |
|---|---|
| `buswatch-edge` | nginx: `/` shell, `/remotes/<id>/` cada MFE, `/api/<id>/` cada servicio, `/socket.io`, y `/v2`, `/ai`, `/v1`, `/otlp`, `/live`, `/entra`, `/apim`, `/kv`, `/appconfig`, `/mock` para tus apps (`docker/nginx.edge.conf`) |
| `buswatch-svc-<id>` | Una app NestJS cada uno, con la misma imagen del backend (`BUSWATCH_APP` elige cuál) |
| `buswatch-mfe-<id>` | Un bundle de microfrontend cada uno, con su `remoteEntry.js` |
| `buswatch-shell` | Shell federado; `remotes.config.json` apunta a `/remotes/<id>/remoteEntry.js` |
| `buswatch-redis` | Comparte el Hub de WebSocket entre procesos (adaptador Redis de Socket.IO, `REDIS_URL`) |

Cada servicio tiene su propio servidor Socket.IO y el navegador abre un solo socket. El adaptador Redis entrega a ese socket los eventos que emite cualquier servicio, así que las actualizaciones en vivo funcionan igual que en un solo proceso. Después de agregar un módulo, `node scripts/gen-split.mjs` regenera sus servicios y rutas del edge a partir de `remotes.json`.

`pnpm docker:split:down` lo detiene. `pnpm docker:clean` elimina los contenedores y volúmenes de los dos modos.

---

## Build y pruebas

```bash
pnpm --filter @buswatch/mfe-<id> build   # un remote: dist/ con remoteEntry.js y un index.html independiente
pnpm --filter @buswatch/shell build      # shell con todos los módulos incluidos
pnpm build:web                           # federado: shell + cada remote en dist-web/remotes/<id>/
pnpm --filter @buswatch/be-services build
pnpm typecheck                           # todos los paquetes
pnpm --filter @buswatch/be-services test # specs de Vitest del backend (*.spec.ts)
```

En modo federado, el shell resuelve la URL de cada `remoteEntry` en tiempo de ejecución, en este orden:

1. una URL guardada por el usuario (tarjeta offline → **Change**);
2. `remotes.config.json` junto a su `index.html`;
3. `http://<host del shell>:<puerto de dev>/remoteEntry.js`.

---

## Shell y contratos

**Shell**

- **Barra de actividad**: los 10 módulos en 3 grupos (core, ops, data), `Alt+1`…`Alt+0`, cada uno con un indicador de estado en vivo.
- **Cabecera**: breadcrumb (cada módulo lo extiende), paleta de comandos (`Ctrl/⌘+K`), campo de correlación global (pega un OperationId para seguirlo entre módulos) y **Export / Import** del workspace (`buswatch-workspace.json`, [SD-13](docs/diagrams/sequence-diagrams/sd-13-workspace.mmd)).
- **Resiliencia**: cada módulo se monta detrás de un error boundary. Un remote offline muestra el comando que lo arranca; un fallo queda dentro de ese módulo.
- **Deep links**: el estado del módulo vive en la query de la URL (`/postgres?schema=public&table=orders`, `/telemetry?op=<id>`). Atrás y adelante funcionan.

**`@buswatch/shared-sdk`**

- **`BuswatchRemoteProps`**: lo que el shell pasa al `./App` de cada módulo (`moduleId`, `params`, `navigate`, `bus`, `trace`, `standalone`, …).
- **Bus de eventos** (`window.__BUSWATCH_BUS__`): `shell:navigate`, `shell:params`, `shell:breadcrumb`, `shell:toast`, `trace:correlate`, `trace:clear`, `workspace:imported`.
- **Hooks**: `useRemoteParams`, `useBreadcrumb`, `useTrace`, `useStoredState` (las claves con prefijo `buswatch.` viajan con el workspace), `useRoom`, `useRealtimeEvent`, `useRealtimeStatus`.
- **HTTP**: `apiFetch` lanza `ApiError` con método, ruta, estado y tipo (`unreachable`, `backend-unavailable`, `server`, `client`) y un mensaje legible.
- **UI**: `SettingsDialog`, `SpinUpButton`, `ConfirmDialog`, `Pill`, `StatusDot`, `EmptyState`, `ErrorBanner`, y las clases `.btn`, `.input`, `.label`, `.kbd` e `.icon-btn`.
- **Vite**: `defineRemoteConfig({ id })` y `defineShellConfig()` (Module Federation con `react`, `react-dom` y el SDK como singletons).

---

## Agregar un módulo

Las reglas completas están en [AGENTS.md](AGENTS.md). En resumen:

- `packages/mfe-<id>` con `defineRemoteConfig({ id })` y un `App` exportado por defecto (botón Settings, Spin up si tiene contenedor, `useRoom`, `config:reloaded`);
- `be-services/svc-<id>` con un `HotConfigService`, DTO de `class-validator` y `bootstrapService`;
- registro en `remotes.json`, `nest-cli.json`, `tsconfig.json`, `scripts/build-all.mjs` y el api-gateway;
- `node scripts/gen-split.mjs`, que agrega su contenedor y sus rutas del edge al despliegue split.

---

## Comportamiento de los emuladores

Verificado contra los emuladores en ejecución:

- **El cursor de peek de Service Bus vive en el servidor y lo comparten todos los clientes.** La API siempre pagina desde la secuencia 0.
- **Los contadores de runtime no son fiables** (0 activos y 0 en DLQ cuando hay mensajes). Los conteos salen de hacer peek.
- **Las suscripciones con sesiones necesitan un receptor de sesión.** Un mensaje sin SessionId va a la DLQ.
- **`acceptNextSession` ignora `abortSignal`.** La API lo compite contra `SERVICEBUS_SESSION_TIMEOUT_MS`.
- **Las entidades se pueden crear y borrar en caliente, pero solo por el endpoint de administración (puerto 5300), no por AMQP (5672).** Lo creado así se pierde al reiniciar el emulador (lo reconstruye todo desde `config.json`), por eso Buswatch también escribe cada cambio en `config.json`. Editar una entidad existente y los contadores de runtime fallan con un error de parseo, así que la UI solo ofrece crear y borrar.
- **Los filtros SQL admiten `LIKE` e `IS NULL`.**
- **Cada arranque del emulador borra y recrea sus bases SQL**, así que un reinicio vacía siempre las colas. Las entidades vuelven desde `config.json`; los mensajes no.
- **`/health` puede seguir en `unhealthy` mientras AMQP y la API de administración funcionan.** Buswatch confirma el estado contra la API de administración (`/$Resources/topics` en el puerto 5300) antes de mostrar el emulador como offline; Spin up espera en ese mismo endpoint.
- **En WSL2 un puerto publicado acepta TCP aunque el contenedor esté caído.** Por eso las comprobaciones de disponibilidad usan HTTP.
- **El `processUptime` del host de Functions no coincide con su tiempo real de actividad**, así que la UI no lo muestra.
- **`java.net.http` ofrece `Upgrade: h2c` en los POST por HTTP sin cifrar.** El ingress de Container Apps quita los upgrades que no son WebSocket para que esas peticiones no se queden colgadas.

---

## Pendientes conocidos

Hallazgos de la auditoría de paridad (2026-12-03). Ninguno es un elemento de UI desconectado: son funciones que faltan o errores.

| Módulo | Pendiente |
|---|---|
| Functions | Las apps locales se detienen al reiniciar el backend y no vuelven a arrancar; su registro no se exporta con el workspace |
| Telemetry | `LiveEndpoint=/live/` no tiene handler (404); falta la vista en cascada y el filtro por Custom Dimensions |
| Service Bus | El resubmit desde la DLQ de una suscripción envía al tópico (toda suscripción cuyo filtro coincida recibe una copia); faltan mensajes programados, TTL por mensaje y envío en lote |
| Storage | La subida y el "blob nuevo" sobrescriben sin preguntar; no se puede editar el Content-Type de un blob existente |
| Identity & Gateway | APIM no tiene política de rate limit ni quota |
| Key Vault | `version` es un contador: las versiones anteriores no se pueden leer; no hay soft delete |
| Databases | El rollback de Liquibase está fijo en 1 changeset; no hay vista de índices, FK ni triggers; no se exportan resultados |
| Sandbox | No hay firma HMAC; no hay matching condicional por query, cabecera o body |
| Infrastructure | Los logs se consultan cada 2 s; los valores de las variables no se enmascaran |
| Container Apps | Solo modo de revisión única (sin división de tráfico); no hay health probes ni reglas de escalado |

---

## Anexo: diagramas

Catálogo completo en [`docs/diagrams/README.md`](docs/diagrams/README.md). Los `.mmd` se extraen de [`architecture-diagrams.md`](docs/diagrams/architecture-diagrams.md) y [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md) con `node docs/diagrams/extract-mmd.mjs`: edita los documentos, no los `.mmd`. Los diagramas están en inglés.

### Arquitectura

| Vista | Archivo |
|---|---|
| Contexto del sistema | [`context.mmd`](docs/diagrams/context.mmd) |
| Módulos y servicios del backend | [`containers.mmd`](docs/diagrams/containers.mmd) |
| Dependencias entre módulos | [`cross-module.mmd`](docs/diagrams/cross-module.mmd) |
| Despliegue local | [`deployment-local.mmd`](docs/diagrams/deployment-local.mmd) |
| Despliegue split | [`deployment-split.mmd`](docs/diagrams/deployment-split.mmd) |
| Ciclo de vida de una Function App local | [`lifecycle-function-app.mmd`](docs/diagrams/lifecycle-function-app.mmd) |
| Ciclo de vida de una revisión de Container App | [`lifecycle-revision.mmd`](docs/diagrams/lifecycle-revision.mmd) |
| Ciclo de vida de la configuración en caliente | [`lifecycle-hot-config.mmd`](docs/diagrams/lifecycle-hot-config.mmd) |
| Arquitectura interactiva (Archify) | [`.html`](docs/diagrams/archify/buswatch.architecture.html) · [`.json`](docs/diagrams/archify/buswatch.architecture.json) |

### Secuencias

Todas, con el contexto de cada escenario, en [`sequence-diagrams.md`](docs/diagrams/sequence-diagrams.md).

| ID | Flujo | Archivo |
|---|---|---|
| SD-01 | Arranque del shell y montaje de un módulo | [`sd-01`](docs/diagrams/sequence-diagrams/sd-01-shell-startup.mmd) |
| SD-02 | Salas y eventos en tiempo real | [`sd-02`](docs/diagrams/sequence-diagrams/sd-02-realtime-rooms.mmd) |
| SD-03 | Cambio de configuración en caliente con rollback | [`sd-03`](docs/diagrams/sequence-diagrams/sd-03-hot-config.mmd) |
| SD-04 | Spin Up de un emulador | [`sd-04`](docs/diagrams/sequence-diagrams/sd-04-spin-up.mmd) |
| SD-05 | Peek y resubmit desde la DLQ en Service Bus | [`sd-05`](docs/diagrams/sequence-diagrams/sd-05-servicebus-peek-resubmit.mmd) |
| SD-06 | Live tail de Service Bus | [`sd-06`](docs/diagrams/sequence-diagrams/sd-06-servicebus-live-tail.mmd) |
| SD-07 | Ingesta de telemetría y atribución del remitente | [`sd-07`](docs/diagrams/sequence-diagrams/sd-07-telemetry-ingestion.mmd) · [Archify](docs/diagrams/archify/telemetry-ingestion.sequence.html) |
| SD-08 | Llamada a APIM con un token de Entra ID local | [`sd-08`](docs/diagrams/sequence-diagrams/sd-08-apim-entra.mmd) · [Archify](docs/diagrams/archify/apim-request.sequence.html) |
| SD-09 | Identidad administrada hacia Storage por el proxy RBAC | [`sd-09`](docs/diagrams/sequence-diagrams/sd-09-managed-identity-rbac.mmd) |
| SD-10 | Mock de API externa con escenario y callbacks | [`sd-10`](docs/diagrams/sequence-diagrams/sd-10-sandbox-mock.mmd) |
| SD-11 | Arranque de una Function App local | [`sd-11`](docs/diagrams/sequence-diagrams/sd-11-function-app-start.mmd) |
| SD-12 | Deploy de una revisión de Container App | [`sd-12`](docs/diagrams/sequence-diagrams/sd-12-container-app-deploy.mmd) |
| SD-13 | Export e import del workspace | [`sd-13`](docs/diagrams/sequence-diagrams/sd-13-workspace.mmd) |

### SD-08 — Llamada a APIM con un token de Entra ID local

```mermaid
sequenceDiagram
    autonumber
    participant APP as App cliente
    participant ENT as Entra ID (local)
    participant APIM as Proxy APIM
    participant BE as API backend

    APP->>ENT: POST oauth2/v2.0/token (client_credentials)
    ENT-->>APP: access token RS256
    APP->>APIM: clave de suscripción + Bearer
    alt Clave ausente, desconocida o revocada
        APIM-->>APP: 401
    else JWT inválido · falta scope o rol
        APIM-->>APP: 401 · 403
    else Las políticas pasan
        APIM->>BE: reenvío + traceparent, x-consumer-app, cabeceras inyectadas
        BE-->>APIM: respuesta
        APIM-->>APP: respuesta + x-correlation-id
    end
```

> Diagrama completo, con el registro de tráfico y Telemetry, en [SD-08](docs/diagrams/sequence-diagrams/sd-08-apim-entra.mmd).

### LC-01 — Function App local

```mermaid
stateDiagram-v2
    [*] --> stopped
    stopped --> building : Start con build
    stopped --> starting : Start
    building --> starting : build ok
    building --> crashed : build fallido
    starting --> running : /admin/host/status responde
    running --> crashed : el proceso termina
    running --> stopped : Stop · reinicio del backend
    crashed --> starting : Start / Restart
```

### Cómo renderizar los diagramas

- **Mermaid**: GitHub y Azure DevOps renderizan los bloques de Markdown. En VS Code usa *Markdown Preview Mermaid Support* o *Mermaid Chart*, o `npx -p @mermaid-js/mermaid-cli mmdc -i <archivo>.mmd -o <archivo>.svg`.
- **Archify**: abre los `.html` en el navegador; no necesitan servidor ni red.
