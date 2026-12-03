# @buswatch/mfe-telemetry

Live viewer for the local Application Insights receiver. Port 5184, route `/telemetry`.

- **Receiver**: ingestion endpoint and a ready-to-paste `APPLICATIONINSIGHTS_CONNECTION_STRING`, with accepted/rejected/evicted counters.
- **Filters**: services (`ai.cloud.role`) as they appear, telemetry types and severity, all with live counts. Hidden types and severities are saved in `buswatch.telemetry.*`.
- **Stream**: pushed through the `telemetry` room. **Pause** holds new items until you resume. **Clear** empties the backend buffer for every viewer.
- **Trace correlator**: click an `op:` badge, paste an Operation ID in the shell's correlation input, or open `/telemetry?op=<id>`. Every hop is listed in time order with its offset; the banner shows the item count, the number of services and the end-to-end span.
- **Inspector**: exception type, message and full stack; dependency/request type, target, command/URL, duration and result; custom dimensions, measurements, tags and the raw envelope.

Nothing is invented: a field the SDK did not send is simply not shown.

```bash
pnpm --filter @buswatch/mfe-telemetry dev
```
