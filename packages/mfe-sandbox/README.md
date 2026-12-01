# @buswatch/mfe-sandbox

External APIs and webhooks sandbox. Port 5188, route `/sandbox`.

- **Integrations**: one per external system, each with a namespace (`/mock/{namespace}/…`). Deleting one also deletes its endpoints and webhooks.
- **Inbound mocks**: method (or `ANY`) and path with `:param` and `*`. The URL can be copied. A dropdown switches the active scenario on the fly.
- **Scenarios**: create, duplicate, delete or activate. Each scenario has a status code, a simulated latency (0–30 000 ms, capped by `maxLatencyMs`), response headers and a body that accepts `{{request.params.x}}`, `{{request.query.x}}`, `{{request.headers.x}}`, `{{request.body.a.b}}`, `{{uuid}}` and `{{now}}`. Instead of answering, a scenario can **drop the connection** after the latency to simulate a network failure.
- **Outbound webhooks**: templates with a method, target URL, headers and a payload (`{{uuid}}`, `{{now}}` and `{{timestamp}}` are rendered on each send). **Send webhook** makes the real request from the backend and shows the status, time, headers and body it got back.
- **Traffic**: inbound and outbound exchanges, pushed live through the `sandbox` room. You can filter by direction, namespace or text. Click an exchange to compare its request and response.
- The state is mirrored to `buswatch.sandbox.state`. Importing a workspace replaces the sandbox.
- Deep link: `/sandbox?endpoint=<id>` or `?webhook=<id>`.
