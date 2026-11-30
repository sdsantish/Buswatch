# Module 9: Application Insights Live Telemetry

Application Insights Live Telemetry module for Buswatch provides real-time ingestion and visualization of telemetry data from Azure Application Insights SDKs (Java, .NET, Node.js, Python, etc.).

## Architecture

### Backend (svc-telemetry, Port 4004)

- **GZIP/NDJSON Ingestion:** Accepts compressed and line-delimited JSON payloads from Application Insights SDKs
- **Ring Buffer O(1):** Circular buffer with indices for operationId, roleName, dataType, and severity for fast lookups
- **Hot Config:** Dynamic configuration without restart (buffer size, exclusion filters, connection strings)
- **REST API:** Standard endpoints compatible with Azure Application Insights SDKs
- **WebSocket Broadcasting:** Real-time event streaming via Socket.io room "telemetry"

### Frontend (mfe-telemetry, Port 5184)

- **3-Column Layout:**
  - **Left Panel:** Service filters, data type checkboxes, severity levels, connection string settings
  - **Center Panel:** Live event stream with operation ID search, live/paused toggle, event feed with badges
  - **Right Panel:** Event details inspector with exception stack traces, dependency info, properties table

## Endpoints

### Ingestion

- `POST /v2/track` — Application Insights SDK compatibility endpoint
- `POST /ai/v2/track` — Alternative alias for /v2/track

**Request Format:**
```json
{
  "time": "2024-01-15T10:30:45.123Z",
  "iKey": "...",
  "tags": {
    "ai.operation.id": "|abc123def456",
    "ai.operation.name": "GET /api/users",
    "ai.cloud.role": "frontend-api",
    "ai.cloud.roleInstance": "instance-1"
  },
  "data": {
    "baseType": "MessageData",
    "baseData": {
      "message": "User authenticated successfully",
      "severityLevel": 1
    }
  }
}
```

**Payload Encoding:**
- Single JSON object: `Content-Type: application/json`
- NDJSON: `Content-Type: application/x-ndjson` (one JSON per line)
- GZIP: `Content-Encoding: gzip` (applies to both formats above)

### Retrieval

- `GET /api/telemetry/events` — Query events with filters
  - Query params: `operationId`, `roleName`, `dataType`, `severity`, `search`, `limit`, `offset`
- `GET /api/telemetry/status` — Get buffer status (count, utilization, flush rate)
- `DELETE /api/telemetry/events` — Clear buffer
- `GET /api/telemetry/config` — Get current configuration
- `POST /api/telemetry/config` — Update configuration
- `POST /api/telemetry/connection-string` — Generate APPLICATIONINSIGHTS_CONNECTION_STRING

## Configuration

Persisted in `.buswatch-data/telemetry.config.json`:

```json
{
  "ringBufferSize": 10000,
  "flushIntervalMs": 100,
  "excludeServices": [],
  "excludeFilter": [],
  "connectionString": "InstrumentationKey=...;IngestionEndpoint=http://..."
}
```

## Ring Buffer Details

- **Circular Array:** O(1) insertion, overwrite oldest when full
- **Multiple Indices:**
  - `operationId → Set<number>` (buffer positions)
  - `roleName → Set<number>`
  - `dataType → Set<number>`
  - `severity → Set<number>`
- **Search:** Fast lookup by any index; full scan only if needed
- **Example:** Buffer size 10,000 events at ~100ms flush = ~100 events/flush

## WebSocket Integration

Connect to room `telemetry` for real-time updates:

```javascript
io.on('connection', (socket) => {
  socket.join('telemetry');
  
  // Events emitted every 100ms
  socket.on('status_update', (status) => {
    // { eventCount: 450, bufferIndex: 450, bufferSize: 10000 }
  });
  
  socket.on('new_events', (events) => {
    // Array of TelemetryEvent
  });
  
  socket.on('config_changed', (config) => {
    // Updated configuration
  });
  
  socket.on('buffer_cleared', () => {
    // Buffer was cleared
  });
});
```

## Performance Characteristics

- **Ingestion Rate:** 1,000+ events/sec
- **Query Latency:** <10ms for operationId lookups
- **Memory:** ~1-2 MB per 1,000 events (dependent on message size)
- **Flush Interval:** 100ms (configurable)

## Data Types Supported

- **MessageData:** Log messages (verbose, debug, info, warning, error)
- **ExceptionData:** Exceptions with stack traces
- **RemoteDependencyData:** HTTP calls, database queries, service calls
- **RequestData:** HTTP requests and responses
- **EventData:** Custom application events
- **TraceData:** Structured trace logs

## Example Usage

### Java Application Insights SDK

```java
TelemetryClient client = new TelemetryClient();
client.getContext().getInstrumentationKey().setInstrumentationKey("key");

// Point to local telemetry service
// In application.properties:
// APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=...;IngestionEndpoint=http://localhost:4004/
```

### .NET ApplicationInsights

```csharp
var options = new ApplicationInsightsServiceOptions();
// Connection string configured via IConfiguration or env var APPLICATIONINSIGHTS_CONNECTION_STRING
services.AddApplicationInsightsTelemetry(options);
```

### Node.js SDK

```javascript
const appInsights = require("applicationinsights");
appInsights
  .setup("InstrumentationKey=...;IngestionEndpoint=http://localhost:4004/")
  .start();
```

## Troubleshooting

### No Events Appearing

1. Verify backend is running: `curl http://localhost:4004/api/telemetry/status`
2. Check configuration: `curl http://localhost:4004/api/telemetry/config`
3. Verify connection string in application settings points to `http://localhost:4004/`
4. Check exclusion filters not blocking events

### High Memory Usage

1. Reduce `ringBufferSize` in config
2. Increase flush interval or implement event archival
3. Enable exclusion filters for noisy services

### Latency Issues

1. Verify backend has sufficient CPU/memory
2. Check network latency between SDK and backend
3. Monitor payload sizes (GZIP recommended for large batches)

## Future Enhancements

- Event archival to persistent storage (SQLite, PostgreSQL)
- Event filtering and sampling policies
- Custom aggregations and dashboards
- Trace correlation across services
- Performance profiling integration
- Integration with Azure Application Insights cloud
