# svc-sandbox

Simulated external APIs and outbound webhooks. Runs alone on :4008 and is also mounted in api-gateway.

- `ALL /mock/{namespace}/*`: picks the most specific endpoint (literal segments beat `:param`, which beats `*`, and a specific method beats `ANY`), waits the active scenario's latency, then either answers with its status, headers and templated body or drops the connection. The body arrives raw (`/mock` is in `rawBodyRoutes`). Every exchange is pushed to the `sandbox` room as `sandbox:traffic`.
- `/api/sandbox`: `GET|PUT state` (GET also returns `mockBase`), CRUD for `integrations`, `endpoints` (with their scenarios) and `webhooks`, `PATCH endpoints/:id/active`, `GET|DELETE logs`, and `POST dispatch` (a real outbound request with a timeout).
- Hot config: `logLimit`, `dispatchTimeoutMs`, `maxLatencyMs`.
- State is stored in `.buswatch-data/sandbox-state.config.json`. Path matching and templating are covered by `matching.spec.ts`.
