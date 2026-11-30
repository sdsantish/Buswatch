# @buswatch/mfe-functions

Azure Functions Admin Module (Microfrontend). Manages local Azure Functions Core Tools and Docker containers through a 3-column workspace interface.

## Features

- **Host Management (Left Column)**: Register and select Function Hosts (localhost:port).
- **Control Panel (Center Column)**: View functions, monitor host status, and filter by name/trigger type.
- **Invoker (Right Column)**: JSON payload editor for testing functions and execution history.
- **Real Data Only**: All metrics and actions connect to actual Azure Functions runtime endpoints.

## Development

```bash
# Standalone dev server on http://localhost:5183
pnpm --filter @buswatch/mfe-functions dev

# Type check
pnpm --filter @buswatch/mfe-functions typecheck

# Build
pnpm --filter @buswatch/mfe-functions build
```

## Module Federation

Exposed as a remote at `/functions` on port 5183. Consumes from `@buswatch/shared-sdk` (react, react-dom singleton shares).

## API Endpoints

Backend endpoints at `/api/functions`:

- `POST /host-status` — Query function app runtime status
- `POST /functions` — List all functions in a host
- `POST /invoke-timer` — Trigger a timer-triggered function
- `POST /invoke-http` — Execute an HTTP-triggered function
- `POST /start-container` — Start a Docker container by name
- `GET /config` — Load persisted host configurations
- `POST /config/add` — Register a new Function Host
- `POST /config/update` — Update a Function Host
- `POST /config/delete` — Remove a Function Host

Configuration persists in `.buswatch-data/functions.config.json` (hot reload, no restart needed).
