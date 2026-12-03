# svc-telemetry

Local Application Insights receiver. Standalone on :4004 and mounted in api-gateway (:4000).

Point any SDK (Java agent 3.x, .NET, Node, Python OpenTelemetry distro) at:

```
APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=http://localhost:4000/ai/;LiveEndpoint=http://localhost:4000/live/
```

From a container, use `http://host.docker.internal:4000` and set `publicBaseUrl` so the UI shows that URL.

- Ingestion: `POST /v2/track`, `/v2.1/track`, `/ai/v2/track`, `/ai/v2.1/track`. The body can be a JSON array, a single envelope or NDJSON, optionally gzip/deflate (detected from `Content-Encoding` or the gzip magic bytes). These routes get the raw body (`rawBodyRoutes` in `bootstrapService`), because the SDKs label gzip NDJSON as `application/json`. The response is the standard `{ itemsReceived, itemsAccepted, errors }`.
- Sender: every item carries `source` and `sourceFrom`. Per-app routes name the sender: `/ai/app/<name>/v2[.1]/track` (connection string `IngestionEndpoint=…/ai/app/<name>/`) and `/otlp/app/<name>/v1/{traces,logs,metrics}` (`OTEL_EXPORTER_OTLP_ENDPOINT=…/otlp/app/<name>`). Function Apps and Container Apps run by Buswatch get their own route automatically. Without one, the sender is the SDK role name (`ai.cloud.role` / `service.name`) unless it is an OpenTelemetry placeholder (`unknown_service:*`), and otherwise `anonymous` (`src/telemetry/source.ts`).
- Items go into a circular buffer (`bufferSize`, hot config) and are pushed to the `telemetry` room as `telemetry:items`.
- `GET /api/telemetry/events`, `DELETE /api/telemetry/events`, `GET /api/telemetry/receiver`, `GET/POST/DELETE /api/telemetry/config` (`bufferSize`, `instrumentationKey`, `publicBaseUrl`).

The parser lives in `src/telemetry/envelope.ts` and is covered by `envelope.spec.ts`.
