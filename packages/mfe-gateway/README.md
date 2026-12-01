# @buswatch/mfe-gateway

Local Entra ID and APIM. Port 5185, route `/gateway`.

- **Local tenant**: the issuer, token, discovery, JWKS and APIM URLs, each copyable. Also shows the `kid` of the RS256 signing key.
- **App registrations**: the server generates the `client_id` and `client_secret`. Each app has a token TTL, app roles (claim `roles`) and delegated scopes (`scp`, only in tokens from the debugger). You can rotate the secret or delete the app.
- **APIM APIs**: `/apim/{prefix}/*` → target URL. Each API can require a subscription key, validate a JWT (aud and required scopes or roles), inject headers and remove headers.
- **Subscription keys**: create, copy, revoke or reactivate, and delete. Each key shows how many calls it has made.
- **Logs**: APIM traffic (policy outcome, status, latency) and token requests, pushed live through the `gateway` room. The tab is a deep link (`?tab=tokens`).
- **Workbench**: the token generator signs with the same key as the token endpoint. The JWT inspector checks the signature against the local key (valid, invalid or foreign), shows the expiry countdown and the decoded header and payload. The request inspector shows the client request, the request sent to the backend after policies, and the response.
- **Workspace**: the apps, APIs and keys are mirrored to `buswatch.gateway.state`. Importing a workspace replaces the gateway state.

```bash
pnpm --filter @buswatch/mfe-gateway dev
```
