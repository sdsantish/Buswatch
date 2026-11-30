# Buswatch Key Vault & App Configuration Service

Backend service for managing secrets, feature flags, and configuration with hot reload support.

## Features

- **Hot Configuration**: Create, update, and delete secrets/flags in real-time
- **Azure SDK Compatibility**: REST endpoints for Key Vault and App Configuration
- **Export Utilities**: Generate `.env`, `local.settings.json`, and `application-local.yml`
- **Crypto Secret Generation**: Generate secure random secrets
- **Label Management**: Organize items by labels
- **Feature Flags**: Manage feature toggles with enable/disable
- **Persistent Storage**: All data stored in `.buswatch-data/vault.config.json`

## API Endpoints

### Items Management
- `GET /api/vault/kv/items` - List all items
- `GET /api/vault/kv/items/:id` - Get specific item
- `POST /api/vault/kv/items` - Create item
- `PUT /api/vault/kv/items/:id` - Update item
- `PATCH /api/vault/kv/items/:id/toggle` - Toggle enabled status
- `DELETE /api/vault/kv/items/:id` - Delete item

### Utilities
- `POST /api/vault/generate-secret` - Generate secure secret
- `GET /api/vault/export/:format` - Export items (env/json/yaml)

### Azure SDK Endpoints
- `GET /api/vault/kv/secrets/:name` - Get secret (Azure Key Vault format)
- `GET /api/vault/appconfig/kv/:key` - Get feature flag (App Configuration format)

## Environment Variables

Set in `.env.local`:
- `PORT=4006` - Service port (default: 4006)

## Running

```bash
npm install
npm run start:dev
```

Data persists to `.buswatch-data/vault.config.json`
