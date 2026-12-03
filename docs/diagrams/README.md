# Diagrams — Buswatch

Diagrams as code for Buswatch. There are two source documents:

- [`architecture-diagrams.md`](architecture-diagrams.md): context, containers, cross-module dependencies, local and split deployment, lifecycles.
- [`sequence-diagrams.md`](sequence-diagrams.md): 13 runtime flows, each with its context.

The `.mmd` files are **extracted from those documents**: every Mermaid block has a `<!-- source: path.mmd -->` marker above it. To change a diagram, edit the document and run:

```bash
node docs/diagrams/extract-mmd.mjs   # from azure-local/
```

Don't edit the `.mmd` files directly.

## Layout

```
docs/diagrams/
├── README.md                     this index
├── architecture-diagrams.md      source: architecture views and lifecycles
├── sequence-diagrams.md          source: sequence diagrams by scenario
├── extract-mmd.mjs               regenerates the .mmd files
├── *.mmd                         architecture and lifecycle diagrams
├── sequence-diagrams/            one .mmd per flow
└── archify/                      interactive HTML (Archify) and its JSON source
```

## Index

### Architecture

| File | Mermaid type | View |
|---|---|---|
| [`context.mmd`](context.mmd) | `flowchart` | System context: developer, your services, Buswatch, Docker |
| [`containers.mmd`](containers.mmd) | `flowchart` | Shell, shared-sdk, 10 microfrontends, api-gateway, 10 services |
| [`cross-module.mmd`](cross-module.mmd) | `flowchart` | Backend services calling each other (identity, secrets, telemetry) |
| [`deployment-local.mmd`](deployment-local.mmd) | `flowchart` | `pnpm dev` / `docker compose up`: ports and containers |
| [`deployment-split.mmd`](deployment-split.mmd) | `flowchart` | `docker-compose.split.yml`: edge, one container per service and MFE, Redis |
| [`lifecycle-function-app.mmd`](lifecycle-function-app.mmd) | `stateDiagram-v2` | Local Function App status |
| [`lifecycle-revision.mmd`](lifecycle-revision.mmd) | `stateDiagram-v2` | Container App revision |
| [`lifecycle-hot-config.mmd`](lifecycle-hot-config.mmd) | `stateDiagram-v2` | Hot configuration of a module |

### Sequences

| ID | File | Flow |
|---|---|---|
| SD-01 | [`sd-01-shell-startup.mmd`](sequence-diagrams/sd-01-shell-startup.mmd) | Shell startup and module mount |
| SD-02 | [`sd-02-realtime-rooms.mmd`](sequence-diagrams/sd-02-realtime-rooms.mmd) | Realtime rooms and events |
| SD-03 | [`sd-03-hot-config.mmd`](sequence-diagrams/sd-03-hot-config.mmd) | Hot configuration change with rollback |
| SD-04 | [`sd-04-spin-up.mmd`](sequence-diagrams/sd-04-spin-up.mmd) | Spin Up of an emulator |
| SD-05 | [`sd-05-servicebus-peek-resubmit.mmd`](sequence-diagrams/sd-05-servicebus-peek-resubmit.mmd) | Service Bus peek and resubmit from the DLQ |
| SD-06 | [`sd-06-servicebus-live-tail.mmd`](sequence-diagrams/sd-06-servicebus-live-tail.mmd) | Service Bus live tail |
| SD-07 | [`sd-07-telemetry-ingestion.mmd`](sequence-diagrams/sd-07-telemetry-ingestion.mmd) | Telemetry ingestion and sender attribution |
| SD-08 | [`sd-08-apim-entra.mmd`](sequence-diagrams/sd-08-apim-entra.mmd) | APIM call with a local Entra ID token |
| SD-09 | [`sd-09-managed-identity-rbac.mmd`](sequence-diagrams/sd-09-managed-identity-rbac.mmd) | Managed identity to Storage through the RBAC proxy |
| SD-10 | [`sd-10-sandbox-mock.mmd`](sequence-diagrams/sd-10-sandbox-mock.mmd) | External API mock with scenario and callbacks |
| SD-11 | [`sd-11-function-app-start.mmd`](sequence-diagrams/sd-11-function-app-start.mmd) | Local Function App start |
| SD-12 | [`sd-12-container-app-deploy.mmd`](sequence-diagrams/sd-12-container-app-deploy.mmd) | Container App revision deploy |
| SD-13 | [`sd-13-workspace.mmd`](sequence-diagrams/sd-13-workspace.mmd) | Workspace export and import |

### Interactive (Archify)

Self-contained HTML files: open them in a browser. They include guided views, search, focus, light/dark theme, presentation mode and export. The `.json` file next to each one is its source.

| Diagram | Type | HTML | Source |
|---|---|---|---|
| Buswatch · local Azure console | architecture | [`buswatch.architecture.html`](archify/buswatch.architecture.html) | [`.json`](archify/buswatch.architecture.json) |
| APIM call with a local Entra ID token | sequence | [`apim-request.sequence.html`](archify/apim-request.sequence.html) | [`.json`](archify/apim-request.sequence.json) |
| Telemetry ingestion and sender attribution | sequence | [`telemetry-ingestion.sequence.html`](archify/telemetry-ingestion.sequence.html) | [`.json`](archify/telemetry-ingestion.sequence.json) |

To regenerate one after editing its JSON (with the [Archify](https://github.com/tt-a1i/archify) skill installed):

```bash
node <archify>/bin/archify.mjs deliver architecture docs/diagrams/archify/buswatch.architecture.json docs/diagrams/archify/buswatch.architecture.html --quality showcase
```

## Rendering

- **Mermaid (`.mmd` and the documents)**: GitHub and Azure DevOps render the Markdown blocks. In VS Code use *Markdown Preview Mermaid Support* or *Mermaid Chart*. To export: `npx -p @mermaid-js/mermaid-cli mmdc -i <file>.mmd -o <file>.svg`.
- **Archify**: open the `.html` file directly; it needs no server or network.
