# Sequence diagrams — Buswatch

Every runtime flow of Buswatch, one diagram per scenario, each with its context. The `.mmd` files in [`sequence-diagrams/`](sequence-diagrams) are extracted from the blocks of this document (marker `<!-- source: … -->` above each block): edit this document and extract them again; don't edit the `.mmd` files directly.

Checked against the code on 2026-12-03.

| ID | Scenario | Modules |
|---|---|---|
| [SD-01](#sd-01--shell-startup-and-module-mount) | Shell startup and module mount | shell, shared-sdk |
| [SD-02](#sd-02--realtime-rooms-and-events) | Realtime rooms and events | shared-sdk, shared-backend |
| [SD-03](#sd-03--hot-configuration-change-with-rollback) | Hot configuration change with rollback | every module |
| [SD-04](#sd-04--spin-up-of-an-emulator) | Spin Up of an emulator | infra, service-bus, storage, postgres |
| [SD-05](#sd-05--service-bus-peek-and-resubmit-from-the-dlq) | Service Bus peek and resubmit from the DLQ | service-bus |
| [SD-06](#sd-06--service-bus-live-tail) | Service Bus live tail | service-bus |
| [SD-07](#sd-07--telemetry-ingestion-and-sender-attribution) | Telemetry ingestion and sender attribution | telemetry, functions, container-apps |
| [SD-08](#sd-08--apim-call-with-a-local-entra-id-token) | APIM call with a local Entra ID token | gateway |
| [SD-09](#sd-09--managed-identity-to-storage-through-the-rbac-proxy) | Managed identity to Storage through the RBAC proxy | gateway, storage |
| [SD-10](#sd-10--external-api-mock-with-scenario-and-callbacks) | External API mock with scenario and callbacks | sandbox |
| [SD-11](#sd-11--local-function-app-start) | Local Function App start | functions, vault, telemetry |
| [SD-12](#sd-12--container-app-revision-deploy) | Container App revision deploy | container-apps, vault |
| [SD-13](#sd-13--workspace-export-and-import) | Workspace export and import | shell, every stateful module |

---

## SD-01 — Shell startup and module mount

The shell reads the module registry (`remotes.json`). Locally (`pnpm dev`) every module is a workspace package bundled into the shell; with `BUSWATCH_FEDERATED=true` each one is a Module Federation remote whose `remoteEntry.js` URL is resolved at runtime. Each module runs behind an error boundary, so an offline or crashing module never takes the shell down.

<!-- source: sequence-diagrams/sd-01-shell-startup.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant SH as Shell (:5173)
    participant REG as remotes.json
    participant RH as RemoteHost + error boundary
    participant MFE as mfe-#lt;id#gt; ./App
    participant API as api-gateway (:4000)

    DEV->>SH: open /service-bus?queue=orders
    SH->>REG: read modules (route, port, icon, group)
    SH->>SH: router: route → module id, query → params
    alt Local mode (default)
        SH->>RH: mount the bundled workspace package
    else Federated mode
        SH->>SH: remoteEntry URL: saved override → remotes.config.json → http://host:#lt;port#gt;
        SH->>RH: load remoteEntry.js and ./App
        alt Remote offline
            RH-->>DEV: offline card with the command that starts it
        end
    end
    RH->>MFE: render App(BuswatchRemoteProps: params, navigate, bus, trace)
    MFE->>SH: shell:breadcrumb (useBreadcrumb)
    MFE->>API: GET /api/#lt;id#gt;/… (apiFetch, proxied by Vite)
    API-->>MFE: JSON
    MFE-->>DEV: module view
    Note over RH,MFE: A crash inside the module is caught by its error boundary
```

## SD-02 — Realtime rooms and events

One Socket.IO client per browser tab (`getRealtime()`), one Hub per backend process. A module joins its room while mounted; services emit to rooms. In the split deployment the Redis adapter carries events between processes.

<!-- source: sequence-diagrams/sd-02-realtime-rooms.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant MFE as Module (useRoom / useRealtimeEvent)
    participant RT as Realtime client (shared-sdk)
    participant HUB as WebSocket Hub
    participant SVC as Domain service
    participant RED as Redis adapter (split only)

    MFE->>RT: useRoom('telemetry')
    RT->>HUB: room:join 'telemetry'
    HUB-->>RT: ack (unknown rooms are rejected)
    SVC->>HUB: RealtimeService.emit('telemetry', 'telemetry:items', payload)
    opt Split deployment
        HUB->>RED: publish to the other processes
        RED-->>HUB: deliver to the socket's process
    end
    HUB-->>RT: telemetry:items
    RT-->>MFE: useRealtimeEvent handler
    MFE->>RT: unmount → room:leave
    Note over RT,HUB: After a reconnect the client rejoins its rooms and the module reloads its data
```

## SD-03 — Hot configuration change with rollback

Every backend module extends `HotConfigService<T>`. Settings change without restart; a failing reload restores the previous file, state and clients.

<!-- source: sequence-diagrams/sd-03-hot-config.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant UI as SettingsDialog
    participant CC as Config controller (/api/#lt;id#gt;/config)
    participant HC as HotConfigService
    participant FS as .buswatch-data/#lt;id#gt;.config.json
    participant HUB as WebSocket Hub

    DEV->>UI: edit a field and save
    UI->>CC: POST /api/#lt;id#gt;/config (partial patch)
    CC->>CC: class-validator DTO (whitelist, forbidNonWhitelisted)
    alt Invalid payload
        CC-->>UI: 400 with the field errors
    else Valid
        CC->>HC: update(patch)
        HC->>FS: write temp file + rename (atomic)
        HC->>HC: onConfigReload(next, previous): rebuild clients and pools
        alt Reload throws
            HC->>FS: restore the previous file
            HC->>HC: restore the previous state and clients
            CC-->>UI: 400 with the reload error
        else Reload ok
            HC->>HUB: config:reloaded on the module room
            CC-->>UI: 200 current config, source and defaults
            HUB-->>UI: other open views refetch
        end
    end
```

## SD-04 — Spin Up of an emulator

`SpinUpButton` calls `ensure-service` (or the module's own `ensure-up` / `start`). `DockerOrchestratorService.ensureStack` reuses existing containers, creates missing ones or falls back to Compose, then waits on an HTTP readiness probe (TCP lies on WSL2).

<!-- source: sequence-diagrams/sd-04-spin-up.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant UI as SpinUpButton
    participant INF as svc-infra / module ensure-up
    participant DO as DockerOrchestratorService
    participant DK as Docker (API or wsl -- docker)
    participant EMU as Emulator container
    participant HUB as WebSocket Hub (room infra + module room)

    UI->>INF: POST /api/infra/ensure-service {service}
    INF->>DO: ensureStack(name, containers, compose, ready)
    DO->>EMU: HTTP readiness probe
    alt Already answering
        DO-->>UI: already-running
    else Docker API reachable
        DO->>DK: start existing / create missing containers (pull if needed)
        DO->>HUB: infra:service, infra:pull progress
    else API unreachable or containers missing
        DO->>DK: docker compose up -d #lt;services#gt;
        DO->>HUB: infra:compose output lines
    end
    loop until ready or timeout
        DO->>EMU: HTTP readiness probe
    end
    DO->>HUB: infra:ensure done
    DO-->>UI: EnsureServiceResult (strategy, status, url)
    Note over INF,EMU: Service Bus also reconnects its AMQP pool; Storage applies CORS once Azurite answers
```

## SD-05 — Service Bus peek and resubmit from the DLQ

Peek reads without locking (paging from sequence 0, because the emulator's peek cursor is server-side and shared). Resubmit sends a copy with a new `MessageId` (duplicate detection would drop an exact copy) and then completes the DLQ message by sequence number.

<!-- source: sequence-diagrams/sd-05-servicebus-peek-resubmit.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant UI as Service Bus module
    participant API as svc-service-bus
    participant POOL as AMQP link pool
    participant EMU as Service Bus emulator

    DEV->>UI: open subscription → Dead-letter tab
    UI->>API: POST /messages/peek {topic, subscription, subQueue: deadLetter}
    API->>POOL: withPeekReceiver
    POOL->>EMU: peekMessages(from sequence 0, pages)
    EMU-->>API: messages + DeadLetterReason / ErrorDescription
    API-->>UI: newest first (total, capped)
    DEV->>UI: Resubmit message #42
    UI->>API: POST /messages/send (same body, properties, new MessageId)
    API->>POOL: withSender(entity)
    POOL->>EMU: sendMessages
    Note over EMU: Sent to the topic: every subscription whose filter matches gets a copy
    UI->>API: POST /messages/delete {subQueue: deadLetter, sequenceNumber: 42}
    API->>EMU: receive (peekLock) and scan for #42
    EMU-->>API: message #42
    API->>EMU: complete(#42), abandon the others
    API-->>UI: deleted, scanned
    UI-->>DEV: Resubmitted and removed from DLQ
```

## SD-06 — Service Bus live tail

The live tail is a per-socket poll on the server (`sb:watch`), not a receiver: it never consumes messages. It sends `sb:messages` only when the content changed and `sb:tick` otherwise.

<!-- source: sequence-diagrams/sd-06-servicebus-live-tail.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant UI as Service Bus module
    participant GW as Realtime gateway (svc-service-bus)
    participant EMU as Service Bus emulator

    UI->>GW: sb:watch {key, target, subQueue, maxMessages}
    GW-->>UI: ack {intervalMs = livePollMs}
    loop every livePollMs (hot config)
        GW->>EMU: peek (no lock, no consumption)
        alt Content changed
            GW-->>UI: sb:messages {newSequenceNumbers, messages, total}
        else Nothing changed
            GW-->>UI: sb:tick {fetchedAt, total}
        end
        opt Peek fails
            GW-->>UI: sb:stream-error
        end
    end
    UI->>GW: sb:unwatch {key} (or the socket disconnects)
```

## SD-07 — Telemetry ingestion and sender attribution

Buswatch gives each Function App and Container App it runs its own ingestion route, so every item has a sender even when the SDK reports no role name. Interactive version: [`archify/telemetry-ingestion.sequence.html`](archify/telemetry-ingestion.sequence.html).

<!-- source: sequence-diagrams/sd-07-telemetry-ingestion.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant RUN as svc-functions / svc-container-apps
    participant APP as Your app (AI agent or OTel SDK)
    participant RCV as Telemetry receiver
    participant BUF as Circular buffer
    participant HUB as WebSocket Hub
    participant UI as Telemetry module

    RUN->>APP: APPLICATIONINSIGHTS_CONNECTION_STRING IngestionEndpoint=…/ai/app/#lt;name#gt;/
    RUN->>APP: OTEL_EXPORTER_OTLP_ENDPOINT=…/otlp/app/#lt;name#gt;
    alt Application Insights SDK / agent
        APP->>RCV: POST /ai/app/#lt;name#gt;/v2.1/track (JSON, NDJSON, gzip)
        RCV->>RCV: parse envelopes
    else OpenTelemetry exporter
        APP->>RCV: POST /otlp/app/#lt;name#gt;/v1/traces | v1/logs (protobuf or JSON)
        RCV->>RCV: spans and logs → request / dependency / trace items
    end
    RCV->>RCV: sender = route app, else role name unless unknown_service:*, else anonymous
    RCV->>BUF: add items (evict the oldest beyond bufferSize)
    RCV-->>APP: 200 itemsAccepted (AI) / empty Export*ServiceResponse (OTLP)
    BUF->>HUB: telemetry:items
    HUB-->>UI: items
    UI->>UI: filter by sender, kind, severity · group by service or operation
    Note over APP,RCV: Without a per-app route (/v2/track, /v1/traces) the sender comes from the role name
```

## SD-08 — APIM call with a local Entra ID token

The APIM proxy applies the subscription key, then the JWT (signature, `exp`, `aud`, scopes or roles), then the header transformation, and forwards with `traceparent`. Interactive version: [`archify/apim-request.sequence.html`](archify/apim-request.sequence.html).

<!-- source: sequence-diagrams/sd-08-apim-entra.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant APP as Client app
    participant ENT as Entra ID (local) /entra/{tenant}
    participant APIM as APIM proxy /apim/{prefix}
    participant BE as Backend API (targetUrl)
    participant LOG as Traffic log + Hub
    participant TEL as Telemetry

    APP->>ENT: POST oauth2/v2.0/token (client_credentials)
    ENT-->>APP: RS256 access token (roles, scp, aud)
    APP->>APIM: request + Ocp-Apim-Subscription-Key + Authorization: Bearer
    APIM->>APIM: API by prefix
    alt No API at the prefix
        APIM-->>APP: 404 Resource not found
    else Subscription required and key missing, unknown or revoked
        APIM-->>APP: 401 subscription key
    else JWT missing, bad signature, expired or wrong audience
        APIM->>ENT: verify against the local JWKS
        APIM-->>APP: 401 Unauthorized
    else Required scope or role missing
        APIM-->>APP: 403 Forbidden
    else Policies pass
        APIM->>APIM: drop key header and removeHeaders, add injectHeaders, x-consumer-app, x-correlation-id, traceparent
        APIM->>BE: forward (proxyTimeoutMs)
        BE-->>APIM: response
        APIM-->>APP: response + x-correlation-id
    end
    APIM->>LOG: gateway:traffic (policy outcome, headers, bodies)
    APIM->>TEL: request item "APIM · #lt;api#gt;"
```

## SD-09 — Managed identity to Storage through the RBAC proxy

The app keeps `ManagedIdentityCredential`. Buswatch issues the token at `/msi/token` and the HTTPS RBAC proxy checks the role assignment on every request, returning Azure's own `401`/`403` errors.

<!-- source: sequence-diagrams/sd-09-managed-identity-rbac.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant APP as App (ManagedIdentityCredential)
    participant MSI as /msi/token (svc-gateway)
    participant PX as RBAC proxy https://localhost:10100
    participant GW as Identity & Gateway (grants, JWKS)
    participant AZ as Azurite

    APP->>MSI: GET ?resource=https://storage.azure.com&client_id=… + X-IDENTITY-HEADER
    alt Unknown client_id or no resource
        MSI-->>APP: 400 with the reason
    else User-assigned identity exists
        MSI-->>APP: RS256 token (aud storage, appid = client_id)
    end
    APP->>PX: Blob REST call + Authorization: Bearer
    PX->>GW: GET /api/gateway/rbac/grants (cached 2 s)
    PX->>GW: JWKS of the local tenant
    PX->>PX: verify issuer, audience, signature
    PX->>PX: REST call → action on container (or * account)
    alt No or invalid token
        PX-->>APP: 401 InvalidAuthenticationInfo
    else No role grants the action
        PX-->>APP: 403 AuthorizationPermissionMismatch
    else Allowed
        PX->>AZ: forward with the account key
        AZ-->>PX: response
        PX-->>APP: response
    end
    PX->>PX: storage:proxy entry (who, action, role, outcome)
```

## SD-10 — External API mock with scenario and callbacks

A mock is matched by namespace, method and path (`:param`, `*`, most specific wins). The active scenario decides status, latency (or a dropped connection), headers and a templated body; its callbacks fire after the response, as a real provider would notify back.

<!-- source: sequence-diagrams/sd-10-sandbox-mock.mmd -->
```mermaid
sequenceDiagram
    autonumber
    participant SVC as Your service
    participant MK as /mock/{namespace}/… (svc-sandbox)
    participant ST as Sandbox state
    participant SND as Sender (callbacks)
    participant TGT as Callback target (e.g. a listener)
    participant UI as Sandbox module

    SVC->>MK: GET /mock/bantotal/odwsbt_Authenticate
    MK->>ST: resolve(namespace, method, path)
    alt Namespace or route not found
        MK-->>SVC: 404 namespace_not_found / route_not_found
    else Match
        ST-->>MK: endpoint, params, active scenario
        MK->>MK: wait min(latencyMs, maxLatencyMs)
        alt Scenario mode close
            MK--xSVC: socket destroyed (ECONNRESET)
        else Scenario mode respond
            MK->>MK: render {{request.params|query|headers|body}}, {{uuid}}, {{now±}}, env vars
            MK-->>SVC: status + headers + body, x-buswatch-scenario
            MK->>SND: fireCallbacks(scenario.callbacks)
            SND->>TGT: HTTP callback (templated)
        end
    end
    MK->>UI: sandbox:traffic (request, response, scenario, latency)
    Note over UI,ST: PATCH /api/sandbox/endpoints/:id/active switches the scenario without redeploying anything
```

## SD-11 — Local Function App start

Buswatch layers the settings (Buswatch defaults < identity and local CA < `local.settings.json` < overrides), resolves Key Vault references, starts Core Tools and polls the host until it answers.

<!-- source: sequence-diagrams/sd-11-function-app-start.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant UI as Functions module
    participant LA as LocalAppsService
    participant KV as svc-vault (/kv/secrets)
    participant PR as Core Tools process (func host start)
    participant HOST as Functions host /admin

    DEV->>UI: Start (optionally Build)
    UI->>LA: POST /api/functions/apps/:id/start {build}
    LA->>LA: settings: defaults (AzureWebJobsStorage, telemetry route, agent) < identity < local.settings.json < overrides
    LA->>KV: resolve Key Vault references
    KV-->>LA: secret values (or a note per missing secret)
    opt build (Java / Maven, Node)
        LA->>LA: mvn package / npm install + build (building)
    end
    LA->>PR: spawn with the merged environment (starting)
    PR-->>UI: functions:log lines (live)
    loop until /admin/host/status answers or startTimeoutMs
        LA->>HOST: GET /admin/host/status
    end
    HOST-->>LA: Running
    LA-->>UI: running (functions:app)
    alt Process exits
        LA-->>UI: crashed with the exit code
    end
    Note over LA,PR: A backend restart kills the process (onModuleDestroy); the app stays stopped until started again
```

## SD-12 — Container App revision deploy

Each change creates an immutable revision (`revNNN`). Single revision mode: once the new replicas run, the previous revision's replicas go away; a failed revision leaves the active one running.

<!-- source: sequence-diagrams/sd-12-container-app-deploy.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant UI as Container Apps module
    participant ACA as ContainerAppsService
    participant DK as Docker
    participant KV as svc-vault
    participant ING as Ingress (:1808x)

    DEV->>UI: Deploy (image, Dockerfile or local project)
    UI->>ACA: POST /api/container-apps/apps/:name/revisions
    ACA->>ACA: new revision revNNN (provisioning)
    alt Local project
        ACA->>ACA: pre-build on the host (mvnw / npm), generated Dockerfile (+ local-files/)
        ACA->>DK: docker build -t buswatch-aca/#lt;app#gt;:revNNN
    else Dockerfile
        ACA->>DK: docker build
    else Image
        ACA->>DK: use the image
    end
    ACA->>DK: network buswatch-aca-#lt;env#gt; (create if missing)
    ACA->>ACA: env files + secretref + identity + OTLP route
    ACA->>KV: resolve secrets and Key Vault references
    loop each replica
        ACA->>DK: docker run --network buswatch-aca-#lt;env#gt; (published port if external)
    end
    alt All replicas running
        ACA->>DK: remove the previous revision's replicas
        ACA->>ING: open / update upstreams
        ACA-->>UI: revNNN active (container-apps:changed)
    else Any step fails
        ACA->>DK: remove the failed revision's replicas
        ACA-->>UI: revNNN failed, previous revision keeps serving
    end
    Note over UI,ACA: Rollback = activate an earlier revision (POST …/revisions/:revision/activate)
```

## SD-13 — Workspace export and import

The workspace file carries every `buswatch.*` localStorage key. Modules whose state lives in the backend mirror it to `buswatch.<id>.state`, and on `workspace:imported` push it back with `PUT /api/<id>/state`.

<!-- source: sequence-diagrams/sd-13-workspace.mmd -->
```mermaid
sequenceDiagram
    autonumber
    actor DEV as Developer
    participant SH as Shell header
    participant LS as localStorage (buswatch.*)
    participant BUS as Event bus
    participant MFE as Stateful module (Gateway, Vault, Postgres, Sandbox, Container Apps)
    participant API as svc-#lt;id#gt;

    Note over MFE,LS: After every load or change the module mirrors its backend state to buswatch.#lt;id#gt;.state
    DEV->>SH: Export
    SH->>LS: read every buswatch.* key
    SH-->>DEV: download buswatch-workspace.json
    DEV->>SH: Import buswatch-workspace.json
    SH->>LS: remove current buswatch.* keys, write the imported ones
    SH->>BUS: workspace:imported {keys}
    BUS-->>MFE: workspace:imported
    MFE->>API: PUT /api/#lt;id#gt;/state (from buswatch.#lt;id#gt;.state)
    API-->>MFE: applied state
    Note over MFE,API: Functions local apps are not part of the workspace yet
```
