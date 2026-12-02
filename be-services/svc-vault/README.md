# svc-vault

Local Key Vault and App Configuration. Data is stored in `.buswatch-data/buswatch-vault.json` (the file name is part of the hot config). Runs alone on :4006 and is also mounted in api-gateway.

## Admin (`/api/vault`)

`GET items`, `POST items`, `PUT items/:id`, `PATCH items/:id/toggle`, `DELETE items/:id`, `POST labels`, `DELETE labels/:name` (empty labels only), `PUT state` (workspace import), and `GET export/{env|local.settings.json|yaml}?label=&download=1`.

Export rules:

- `.env`: names in `UPPER_SNAKE_CASE`, with `__` for each level (`Database--ConnectionString` → `DATABASE__CONNECTION_STRING`). Flags become `FEATURE_MANAGEMENT__<NAME>`.
- `local.settings.json`: `Values` is flat and uses `__` as the separator. Flags become `FeatureManagement__<name>`.
- YAML: `--` and `:` become nested levels, and flags go under `feature-management`.

Exports include only enabled secrets.

## Emulation

| Route | Shape |
| --- | --- |
| `GET /kv/secrets/{name}[/{version}]?label=` | Key Vault SecretBundle (`value`, `id`, `attributes`). A disabled secret returns 403 `Forbidden`; a missing one returns 404 `SecretNotFound`. |
| `GET /kv/secrets?label=` | Listing without values |
| `GET /appconfig/kv/{key}?label=` | App Configuration KeyValue. `.appconfig.featureflag/{name}` returns the flag JSON with content type `application/vnd.microsoft.appconfig.ff+json`. |
| `GET /appconfig/kv?key=prefix*&label=` | `{ items: [...] }` |

### Key Vault over HTTPS (real protocol)

`https://vault.localtest.me:10102/` (hot config `keyVaultHttpsEnabled`, `keyVaultHttpsPort`, `identityUrl`) serves `GET /secrets/{name}[/{version}]` and `GET /secrets` like Azure Key Vault, so `SecretClient` with `ManagedIdentityCredential` works unchanged:

1. without a token it answers 401 with the Entra challenge (`authorization` = the local tenant, `resource` = `https://localtest.me`);
2. the SDK gets a token from `/msi/token` and retries;
3. the token's `appid` needs *Key Vault Secrets User* (or *Officer*) on the secret or on `*` (Identity & Gateway → role assignments), otherwise 403.

The vault URL must be a subdomain: the SDKs only accept a challenge resource that is a parent domain of the vault host. `localtest.me` resolves to 127.0.0.1 through public DNS and the local certificate covers `*.localtest.me`. It reads the `default` label.

When `inheritDefaultLabel` is on (hot config), a label inherits every `default` key it does not redefine, like an App Configuration label override.
