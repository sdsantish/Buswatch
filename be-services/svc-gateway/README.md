# svc-gateway

Local Entra ID (OIDC, RS256) and APIM. Runs alone on :4005 and is also mounted in api-gateway (:4000).

## Entra ID (`/entra/{tenant}`)

| Route | |
| --- | --- |
| `GET /entra/{tenant}/v2.0/.well-known/openid-configuration` | discovery |
| `GET /entra/{tenant}/discovery/v2.0/keys` | JWKS with the public key |
| `POST /entra/{tenant}/oauth2/v2.0/token` | `client_credentials` (secret in the body or Basic auth); `scope=api://x/.default` → `aud=api://x` |

Errors use Entra's shape (`invalid_client`, `AADSTS7000215`, …). The RSA-2048 key is stored in `.buswatch-data/gateway-keys.config.json`, so tokens survive restarts. Any OIDC library can validate them through discovery and JWKS. From containers, set `issuerBaseUrl` (for example `http://host.docker.internal:4000`) so `iss` matches what the services see.

## APIM (`/apim/{prefix}/*`)

Policies are applied in order: subscription key (`Ocp-Apim-Subscription-Key` or `?subscription-key`), then the JWT (signed by the local key, valid `exp`, this tenant's `iss`, optional `aud`, scopes or roles in `scp`/`roles`), then the header transformation (`X-Forwarded-*`, `X-Correlation-Id`, `X-Consumer-App`, injected and removed headers). The body is forwarded byte for byte: `/apim` is in `rawBodyRoutes`. Each exchange is pushed to the `gateway` room as `gateway:traffic`.

## Admin (`/api/gateway`)

`GET/PUT state`, `POST apps`, `POST apps/:id/secret`, `DELETE apps/:id`, `POST|PUT|DELETE apis[/:id]`, `POST keys`, `PATCH|DELETE keys/:id`, `GET|DELETE logs`, `POST token` (debugger), `POST token/inspect`. Hot config at `/api/gateway/config`: `tenantId`, `issuerBaseUrl`, `proxyTimeoutMs`, `logLimit`.

State (apps, APIs and keys) is stored in `.buswatch-data/gateway-state.config.json`.
