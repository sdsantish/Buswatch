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

When `inheritDefaultLabel` is on (hot config), a label inherits every `default` key it does not redefine, like an App Configuration label override.
