# @buswatch/mfe-infra

**Docker & Containers Health** - Remote microfrontend for infrastructure monitoring.

## Features

- **Real Docker Data**: Connects directly to Docker daemon via `dockerode`
- **3-Column Workspace**:
  - **Left**: Compose stacks, state filters, global metrics
  - **Center**: Container grid with live CPU/RAM metrics, port navigation, action buttons
  - **Right**: Live logs viewer, environment variables, network info
- **Live Monitoring**: 5-second auto-refresh for container stats and state
- **Container Actions**: Start, stop, restart with real-time feedback
- **Port Mapping**: Click to open mapped ports in browser
- **Search & Filter**: Search by name, image, or exposed port

## Architecture

```
packages/mfe-infra/
├── src/
│   ├── App.tsx                    # 3-column layout & state management
│   ├── main.tsx                   # Module Federation export
│   ├── components/
│   │   ├── StackList.tsx          # Left column (stacks & filters)
│   │   ├── ControlPanel.tsx       # Center column (container grid)
│   │   └── Invoker.tsx            # Right column (logs & inspect)
│   └── services/
│       └── infra-admin.service.ts # HTTP client with timeout management
├── package.json                   # Module Federation config
├── vite.config.ts                 # Vite + MFE setup
└── tsconfig.json
```

## Development

```bash
# Install dependencies (from monorepo root)
pnpm install

# Start development server (port 5189)
pnpm --filter @buswatch/mfe-infra dev

# Type check
pnpm --filter @buswatch/mfe-infra typecheck

# Build for production
pnpm --filter @buswatch/mfe-infra build
```

## Integration with Buswatch Shell

The MFE is automatically mounted at `/infra` route when the Shell includes it in `remotes.json`. It consumes:
- `@buswatch/shared-sdk` for breadcrumb publishing and notifications
- WebSocket connection via `@buswatch/shared-backend` for real-time updates

## API Endpoints

All calls to `http://localhost:4009/api/infra/*`:

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/status` | Docker daemon connection status |
| GET | `/containers` | List all containers with metadata |
| GET | `/containers/:id/stats` | Real-time CPU/memory metrics |
| GET | `/containers/:id/logs` | Last 200 lines of container logs |
| GET | `/containers/:id/inspect` | Environment vars, networks, mounts |
| POST | `/containers/:id/start` | Start a container |
| POST | `/containers/:id/stop` | Stop a container |
| POST | `/containers/:id/restart` | Restart a container |
| GET | `/config` | Hot config (Docker socket, compose paths) |
| PUT | `/config` | Update hot config |

## Browser Compatibility

- Chrome/Edge 100+
- Firefox 100+
- Safari 16+
- Requires Docker daemon running locally

## Performance Notes

- Container stats are fetched every 5 seconds (configurable)
- Logs limit: last 200 lines (capped to prevent memory issues)
- ANSI codes cleaned from logs automatically
- Timeout: 2 seconds for all HTTP requests
