# Architecture diagrams — Buswatch

Architecture views of Buswatch, from the system context down to the lifecycles of the resources it manages. The `.mmd` files next to this document are extracted from its blocks (marker `<!-- source: … -->` above each block): edit this document and extract them again.

Interactive version of the container view: [`archify/buswatch.architecture.html`](archify/buswatch.architecture.html) (open it in a browser: guided views, search, light/dark theme, export).

Checked against the code on 2026-12-03.

---

## 1. System context

Who uses Buswatch and what it talks to. Your local services keep their Azure SDKs and configuration shape: they only point at local endpoints.

<!-- source: context.mmd -->
```mermaid
flowchart LR
    DEV(["Developer<br/>browser"])
    APPS(["Your local services<br/>Functions · listeners · managers · Insomnia"])

    subgraph BW["Buswatch (azure-local)"]
        UI["Console<br/>shell + 10 modules"]
        BE["Backend<br/>api-gateway :4000"]
    end

    subgraph EMU["Docker Engine (Windows or WSL)"]
        SB[["Service Bus emulator<br/>+ SQL Server"]]
        AZ[("Azurite")]
        DB[("PostgreSQL · SQL Server · MySQL")]
        ACA["Container Apps replicas"]
    end

    DEV -->|HTTP :5173| UI
    UI -->|"/api · Socket.IO"| BE
    BE -->|AMQP · management| SB
    BE -->|Blob REST| AZ
    BE -->|SQL| DB
    BE -->|Docker API or CLI| ACA
    APPS -->|AMQP :5672| SB
    APPS -->|Blob / Queue| AZ
    APPS -->|"Entra · APIM · Key Vault · App Config · telemetry · mocks"| BE
```

## 2. Containers: modules and backend services

One microfrontend and one NestJS service per Azure service. Locally the shell bundles every module and the api-gateway mounts every domain in one process.

<!-- source: containers.mmd -->
```mermaid
flowchart TB
    subgraph FE["packages/ (frontend)"]
        SHELL["shell :5173<br/>activity bar · palette · correlation · workspace"]
        SDK["shared-sdk<br/>contracts · event bus · realtime · UI · Vite presets"]
        subgraph MFES["mfe-#lt;id#gt; (remote ports 5181–5190)"]
            M1["service-bus"]
            M2["storage"]
            M3["functions"]
            M4["telemetry"]
            M5["gateway"]
            M6["vault"]
            M7["postgres"]
            M8["sandbox"]
            M9["infra"]
            M10["container-apps"]
        end
    end

    subgraph BEP["be-services/ (backend)"]
        GW["api-gateway :4000<br/>every domain + WebSocket Hub"]
        SBK["shared-backend<br/>HotConfigService · DockerOrchestratorService · Hub · bootstrapService"]
        S1["svc-service-bus :4001"]
        S2["svc-storage :4002"]
        S3["svc-functions :4003"]
        S4["svc-telemetry :4004"]
        S5["svc-gateway :4005"]
        S6["svc-vault :4006"]
        S7["svc-postgres :4007"]
        S8["svc-sandbox :4008"]
        S9["svc-infra :4009"]
        S10["svc-container-apps :4010"]
    end

    STORE[(".buswatch-data<br/>config · state · tls")]

    SHELL --> SDK
    MFES --> SDK
    SHELL -->|mounts| MFES
    MFES -->|"/api/#lt;id#gt;"| GW
    GW -->|imports domain modules| S1 & S2 & S3 & S4 & S5 & S6 & S7 & S8 & S9 & S10
    S1 & S2 & S3 & S4 & S5 & S6 & S7 & S8 & S9 & S10 --> SBK
    SBK -->|atomic writes| STORE
```

| Module | Backend | Talks to |
|---|---|---|
| Service Bus | svc-service-bus | Emulator AMQP `:5672` and management `:5300`; `config.json` |
| Storage | svc-storage | Azurite `:10000`; HTTPS RBAC proxy `:10100`/`:10101` |
| Functions | svc-functions | Core Tools processes (local apps), Function hosts `/admin` |
| Telemetry | svc-telemetry | Ingestion only (`/ai`, `/v2`, `/otlp`, `/v1`) |
| Identity & Gateway | svc-gateway | Its own Entra ID, APIM proxy (`:4000/apim`, `:10443`), `/msi/token` |
| Key Vault | svc-vault | Its own store; Key Vault HTTPS `:10102` |
| Databases | svc-postgres | PostgreSQL, SQL Server, MySQL; Liquibase CLI |
| Sandbox | svc-sandbox | `/mock/{namespace}` and outbound HTTP |
| Infrastructure | svc-infra | Docker API or `docker` / `wsl -- docker` CLI |
| Container Apps | svc-container-apps | Docker (networks, builds, replicas), ingress `:18080–18099`, svc-vault |

## 3. Cross-module dependencies (backend)

Services call each other over HTTP through their hot-configured base URLs, never through shared memory, so the split deployment works the same way.

<!-- source: cross-module.mmd -->
```mermaid
flowchart LR
    FN["svc-functions"]
    ACA["svc-container-apps"]
    ST["svc-storage<br/>RBAC proxy"]
    GW["svc-gateway<br/>Entra · APIM · MSI"]
    KV["svc-vault"]
    TEL["svc-telemetry"]
    ANY["svc-gateway · svc-sandbox · svc-container-apps ingress"]

    FN -->|Key Vault references| KV
    ACA -->|secretref · Key Vault references| KV
    FN -->|identity endpoint + header| GW
    ACA -->|IDENTITY_ENDPOINT| GW
    ST -->|rbac/grants · JWKS| GW
    KV -->|"grants · JWKS (HTTPS Key Vault)"| GW
    FN -.->|apps send to /ai/app/#lt;name#gt;| TEL
    ACA -.->|apps send to /otlp/app/#lt;name#gt;| TEL
    ANY -.->|request telemetry| TEL
```

## 4. Local deployment (`pnpm dev` / `docker compose up`)

One backend and one frontend, plus the emulators. This is the only shape used locally.

<!-- source: deployment-local.mmd -->
```mermaid
flowchart LR
    subgraph HOST["Developer machine"]
        BROWSER(["Browser"])
        subgraph NODE["Node (pnpm dev) or containers buswatch-backend / buswatch-web"]
            WEB["Shell (Vite) :5173<br/>proxy /api · /socket.io"]
            API["api-gateway :4000<br/>+ :10100 :10101 :10102 :10443<br/>+ ingress :18080–18099"]
        end
        DATA[(".buswatch-data")]
    end

    subgraph DOCKER["Docker · network buswatch-net"]
        AZ[("buswatch-azurite<br/>:10000 :10001 :10002")]
        MSSQL[("buswatch-mssql :1433")]
        SB[["buswatch-servicebus<br/>:5672 :5300"]]
        PG[("buswatch-postgres :5432")]
        MY[("buswatch-mysql :3306<br/>(optional)")]
        ACA["buswatch-aca-#lt;env#gt; networks<br/>Container Apps replicas"]
    end

    BROWSER --> WEB --> API
    API --> DATA
    API --> AZ
    API --> SB
    SB --> MSSQL
    API --> PG
    API --> MY
    API --> ACA
```

## 5. Split deployment (`docker-compose.split.yml`)

For shared environments: one container per service and per microfrontend behind an nginx edge, with the WebSocket Hub shared through Redis. Generated by `node scripts/gen-split.mjs` from `remotes.json`.

<!-- source: deployment-split.mmd -->
```mermaid
flowchart LR
    BROWSER(["Browser"]) --> EDGE["buswatch-edge (nginx) :8080"]
    APPS(["Your services"]) --> EDGE

    EDGE -->|"/"| SHELL["buswatch-shell<br/>federated"]
    EDGE -->|"/remotes/#lt;id#gt;/"| MFE["buswatch-mfe-#lt;id#gt; × 10<br/>remoteEntry.js"]
    EDGE -->|"/api/#lt;id#gt;/"| SVC["buswatch-svc-#lt;id#gt; × 10<br/>same image, BUSWATCH_APP"]
    EDGE -->|"/v2 /ai /v1 /otlp /live /entra /apim /kv /appconfig /mock"| SVC
    EDGE -->|"/socket.io"| SVC
    SVC <-->|Socket.IO Redis adapter| REDIS[("buswatch-redis")]
    SVC --> EMU[["Emulators<br/>Azurite · Service Bus · PostgreSQL"]]
```

## 6. Lifecycles

### LC-01 — Local Function App

<!-- source: lifecycle-function-app.mmd -->
```mermaid
stateDiagram-v2
    [*] --> stopped : registered
    stopped --> building : Start with build
    stopped --> starting : Start
    building --> starting : build ok
    building --> crashed : Maven / npm failed
    starting --> running : /admin/host/status answers
    starting --> starting : still waiting (startTimeoutMs warning)
    running --> crashed : process exits (non-zero)
    running --> stopped : Stop · backend restart
    starting --> stopped : Stop
    crashed --> starting : Start / Restart
    stopped --> [*] : removed
```

### LC-02 — Container App revision

<!-- source: lifecycle-revision.mmd -->
```mermaid
stateDiagram-v2
    state "ready · active" as active
    state "ready · not active" as standby
    [*] --> provisioning : new revision (deploy or edit)
    provisioning --> active : image · network · replicas running
    provisioning --> failed : build, run or secret error
    provisioning --> failed : interrupted by a backend restart
    active --> active : scale 0..N · restart
    active --> standby : another revision becomes active (its replicas are removed)
    standby --> provisioning : activate (rollback)
    failed --> [*]
    note right of failed
        The previous active revision keeps serving
    end note
```

### LC-03 — Hot configuration

<!-- source: lifecycle-hot-config.mmd -->
```mermaid
stateDiagram-v2
    [*] --> defaults : startup (environment variables)
    defaults --> saved : POST /config valid
    saved --> saved : POST /config valid
    saved --> rolledback : reload throws
    rolledback --> saved : previous file, state and clients restored
    saved --> defaults : DELETE /config
```
