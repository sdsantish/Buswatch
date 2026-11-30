# MFE Telemetry (@buswatch/mfe-telemetry)

Application Insights Live Telemetry Module Federation micro-frontend on port 5184 (route `/telemetry`).

## Overview

Real-time visualization of telemetry events ingested from Azure Application Insights SDKs. Features a 3-column reactive UI for filtering, streaming, and inspecting events with full support for exceptions, dependencies, and custom events.

## Development

```bash
# Install dependencies
npm install

# Start dev server (port 5184)
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Architecture

### Module Federation

- **Remote Entry:** `http://localhost:5184/remoteEntry.js`
- **Exposed Module:** `./App`
- **Route:** `/telemetry` (via shell)
- **Port:** 5184

### Components

#### LeftPanel
- Service filter with event counters
- Data type checkboxes (MessageData, ExceptionData, RemoteDependencyData, RequestData, EventData)
- Severity level filter (Verbose, Information, Warning, Error, Critical)
- Connection string display and copy button
- Settings section

#### CenterPanel
- Operation ID search (trace correlator)
- Live/Paused toggle
- Event stream with:
  - Type icon and severity badge
  - Message/title
  - Operation ID badge
  - Duration or response code
  - Timestamp
- Event selection for details view

#### RightPanel
- Event details inspector with two view modes:
  - **Formatted View:** Exception stack traces, dependency info, request details, properties table
  - **Raw JSON View:** Full envelope structure
- Severity-based styling
- Tags and properties display

### Services

#### TelemetryAdminService
HTTP client wrapping `/api/telemetry/*` endpoints:
- `track(payload)` — Ingest telemetry
- `getEvents(filters)` — Retrieve events
- `getStatus()` — Buffer status
- `clearEvents()` — Clear buffer
- `getConfig()` — Get configuration
- `updateConfig(config)` — Update configuration
- `generateConnectionString(host, port)` — Generate connection string

## State Management

App component holds:
- `events` — Filtered event array
- `selectedEvent` — Currently selected event in RightPanel
- `filters` — FilterState (services, dataTypes, severities, excludeFilter)
- `operationIdFilter` — Global operation ID filter
- `isLive` — Live/paused toggle state
- `connectionString` — Current APPLICATIONINSIGHTS_CONNECTION_STRING
- `eventCounts` — Counter map (services, dataTypes)
- `severityCounts` — Severity level counters

## Polling Strategy

- Polls `/api/telemetry/events` every 1000ms when live
- Applies client-side filters
- Updates event counts and status
- Non-blocking async/await

## Styling

- Tailwind CSS utility classes
- Responsive 3-column layout (fixed widths)
- Custom scrollbar styling
- Severity-based color coding:
  - Verbose (0): Gray
  - Information (1): Blue
  - Warning (2): Yellow
  - Error (3): Orange
  - Critical (4): Red

## Deployment

### Local Testing

```bash
npm run dev
# Access at http://localhost:5184/
```

### Production Build

```bash
npm run build
# Output in `dist/` directory
# Served by HTTP server or integrated into shell app
```

### Module Federation Integration

In shell app (webpack config or Vite):

```javascript
federation({
  remotes: {
    mfe_telemetry: 'mfe_telemetry@http://localhost:5184/remoteEntry.js',
  },
  shared: ['react', 'react-dom', 'zustand', '@buswatch/shared-sdk'],
})
```

Then route:

```jsx
// App.tsx
import { Suspense, lazy } from 'react';

const MfeTelemetry = lazy(() =>
  import('mfe_telemetry/App').then((m) => ({ default: m.default }))
);

// In router
<Route path="/telemetry/*" element={<Suspense fallback={<Loading />}><MfeTelemetry /></Suspense>} />
```

## Configuration

Environment variables:

```bash
# Backend URL for API calls (default: http://localhost:4004)
VITE_TELEMETRY_API_URL=http://localhost:4004
```

## Browser Compatibility

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+

## Performance

- Polling interval: 1000ms (configurable)
- Max events loaded: 500 per poll
- Render time: <100ms for 500 events
- Memory: ~10-20 MB for full buffer visualization

## Keyboard Shortcuts

- `Space` — Toggle live/paused
- `Escape` — Deselect event (clear RightPanel)
- `Ctrl+K` / `Cmd+K` — Focus operation ID search (future enhancement)

## Troubleshooting

### No events showing

1. Check backend is running: `curl http://localhost:4004/api/telemetry/status`
2. Verify MFE can reach backend (check VITE_TELEMETRY_API_URL)
3. Check browser console for errors
4. Verify SDK is sending to correct endpoint

### Live update stops

1. Check network connectivity
2. Verify backend is not crashing
3. Try refreshing page
4. Check browser console for CORS errors

### Slow rendering

1. Increase polling interval in App.tsx
2. Reduce `limit` in getEvents() call
3. Enable exclusion filters to reduce data volume
4. Check browser DevTools for performance bottlenecks

## Development Tips

### Debugging Event Stream

Add to App.tsx for console logs:

```typescript
useEffect(() => {
  console.log(`[Telemetry] Loaded ${events.length} events`);
  console.log(`[Status] ${JSON.stringify(status)}`);
}, [events, status]);
```

### Simulating SDK Traffic

```bash
# From svc-telemetry directory
curl -X POST http://localhost:4004/v2/track \
  -H "Content-Type: application/json" \
  -d '{
    "time": "'$(date -u +%Y-%m-%dT%H:%M:%S.000Z)'",
    "iKey": "test-key",
    "tags": {"ai.operation.id": "|test123", "ai.cloud.role": "test-service"},
    "data": {
      "baseType": "MessageData",
      "baseData": {"message": "Test event", "severityLevel": 1}
    }
  }'
```

## Future Enhancements

- WebSocket real-time updates (reduce polling)
- Export to CSV/JSON
- Saved filters and views
- Full-text search across all properties
- Custom aggregations and charts
- Alert thresholds
- Integration with Shared SDK Global Correlation Search
