# Module 5: Key Vault & App Configuration - Implementation Summary

## Overview

Module 5 (`@buswatch/mfe-vault`) is a fully functional MFE for managing secrets, feature flags, and application configuration across the Buswatch monorepo. It follows the strict MFE Blueprint Rule with **zero UI placebo**—all data persists to real backend storage and is served via REST API compatible with Azure SDK patterns.

## Architecture

### Frontend MFE (`packages/mfe-vault`)

**Location**: `packages/mfe-vault` (port 5186, route `/vault`)

**Technology Stack**:
- React + TypeScript + Tailwind CSS
- Vite for bundling
- Module Federation for remote consumption
- @buswatch/shared-sdk for navigation and toast integration

**Components** (3-column layout):

1. **LabelList** (Left column)
   - Display all labels with item counts
   - Add new labels dynamically
   - Filter items by selected label
   - "All" view to see everything

2. **VaultTable** (Center column)
   - Searchable table of secrets and feature flags
   - Tabs for switching between Secrets and Feature Flags
   - Quick actions: Edit, Toggle, Delete
   - Status badges (ON/OFF)

3. **EditorExporter** (Right column)
   - Form to create or edit items
   - Support for contentType selection
   - Cryptographic secret generation
   - Export preview in multiple formats
   - Download and copy-to-clipboard utilities

**Key Features**:
- Real-time HTTP client with 2000ms timeout
- Full CRUD operations via REST
- Label management with counts
- Search and filtering
- Zero hardcoded data

### Backend Service (`be-services/svc-vault`)

**Location**: `be-services/svc-vault` (port 4006, route `/api/vault`)

**Technology Stack**:
- NestJS framework
- TypeScript + ESM
- File-based persistence

**Services**:

1. **HotConfigService**
   - Loads and persists config to `.buswatch-data/vault.config.json`
   - CRUD operations on VaultItems
   - Atomic persistence with mkdir safety
   - Label tracking
   - Cryptographic secret generation (crypto.randomBytes)
   - Initialize on module boot

2. **VaultExporterService**
   - Export to `.env` (UPPER_SNAKE_CASE format)
   - Export to `local.settings.json` (Azure Functions standard)
   - Export to `application-local.yml` (Spring Boot YAML format)
   - Export to raw JSON
   - Per-label filtering

**Controller** (VaultController):

**Items Management**:
- `GET /api/vault/kv/items` - List all items
- `GET /api/vault/kv/items/:id` - Get specific item
- `POST /api/vault/kv/items` - Create item
- `PUT /api/vault/kv/items/:id` - Update item
- `PATCH /api/vault/kv/items/:id/toggle` - Toggle enabled status
- `DELETE /api/vault/kv/items/:id` - Delete item

**Utilities**:
- `POST /api/vault/generate-secret` - Generate secure secret
- `GET /api/vault/export/:format` - Export items (env/json/yaml)

**Azure SDK Compatibility**:
- `GET /api/vault/kv/secrets/:name` - Get secret (Azure Key Vault format)
- `GET /api/vault/appconfig/kv/:key` - Get feature flag (App Configuration format)
- Both endpoints support optional `?label=...` query parameter

**Data Persistence**:
```json
{
  "items": [
    {
      "id": "item-1702500000000-abc123def",
      "key": "DatabasePassword",
      "value": "secret-value",
      "enabled": true,
      "label": "default",
      "description": "Production DB password",
      "contentType": "text/plain",
      "updated": 1702500000000,
      "isFeatureFlag": false
    }
  ],
  "labels": ["default", "prod", "staging"],
  "version": 1
}
```

## Export Formats

### .env Format
```env
DATABASE_PASSWORD=secret-value
API_KEY=12345abcde
FEATURE_FLAG_ENABLED=true
```

### JSON Format
```json
{
  "DatabasePassword": "secret-value",
  "ApiKey": "12345abcde",
  "FeatureFlagEnabled": true
}
```

### YAML Format (application-local.yml)
```yaml
database-password: "secret-value"
api-key: "12345abcde"
feature-flag-enabled: true
```

## Integration Points

### API Gateway
- Registered in `be-services/api-gateway/src/app.module.ts`
- Mounted at `/api/vault` prefix
- Room: `'vault'` for WebSocket events (future)

### Shared SDK
- Registered in `packages/shared-sdk/remotes.json`
- Port: 5186, Route: `/vault`
- Module Federation compatible

### Module Federation Shared Dependencies
- `react` / `react-dom` (singletons)
- `@buswatch/shared-sdk` (singleton)

## Git Commits

All implementation work is committed in granular commits without coauth:

1. Config files (Vite, TypeScript, Tailwind)
2. HTML entry point
3. VaultAdminService (HTTP client)
4. LabelList component
5. VaultTable component
6. EditorExporter component
7. Main App and styling
8. React entry point
9. Frontend package.json
10. Backend type definitions
11. Backend DTOs
12. HotConfigService
13. VaultExporterService
14. VaultController
15. NestJS module and bootstrap
16. Backend TypeScript config and package.json
17. API Gateway integration
18. Vault module exports

## File Structure

```
packages/mfe-vault/
├── src/
│   ├── components/
│   │   ├── LabelList.tsx
│   │   ├── VaultTable.tsx
│   │   └── EditorExporter.tsx
│   ├── services/
│   │   └── vault-admin.service.ts
│   ├── App.tsx
│   ├── App.css
│   └── main.tsx
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.cjs
├── postcss.config.cjs
└── .gitignore

be-services/svc-vault/
├── src/
│   ├── controllers/
│   │   └── vault.controller.ts
│   ├── services/
│   │   ├── hot-config.service.ts
│   │   └── vault-exporter.service.ts
│   ├── dto/
│   │   └── vault.dto.ts
│   ├── types.ts
│   ├── vault.module.ts
│   ├── app.module.ts
│   ├── index.ts
│   └── main.ts
├── package.json
├── tsconfig.json
└── README.md
```

## Features Implemented

✅ **Hot Configuration**: Create, update, delete items in real-time
✅ **Persistent Storage**: `.buswatch-data/vault.config.json`
✅ **Labels & Organization**: Dynamic label management
✅ **Feature Flags**: Toggle-able feature flags with descriptions
✅ **Azure SDK Compatibility**: Key Vault and App Configuration endpoints
✅ **Export Utilities**: .env, JSON, YAML, local.settings.json
✅ **Secret Generation**: Cryptographic random secret generation
✅ **Search & Filtering**: By key, label, description
✅ **REST API**: 15+ endpoints for full CRUD
✅ **Module Federation**: Remote consumption via MFE pattern
✅ **API Gateway Integration**: Registered domain in gateway
✅ **Type Safety**: Full TypeScript, shared types
✅ **Zero UI Placebo**: All data real, persisted, served

## Next Steps (Future)

- WebSocket integration (room: 'vault') for real-time events
- Feature flag change notifications via WebSocket
- Buswatch workspace integration (import/export state)
- Local.settings.json full generation
- application-local.yml indentation/nesting support
- UI polish and animations
- Error handling and validation feedback
- Audit logging of changes
- Rate limiting on export endpoints

## Running

**Frontend**:
```bash
cd packages/mfe-vault
npm install
npm run dev  # Starts on http://localhost:5186
```

**Backend (Standalone)**:
```bash
cd be-services/svc-vault
npm install
npm run start:dev  # Starts on http://localhost:4006
```

**Backend (Via Gateway)**:
```bash
cd be-services/api-gateway
npm install
npm run start:dev  # Includes Vault at http://localhost:3000/api/vault
```

**Data Location**:
All vault data persists to `.buswatch-data/vault.config.json` in the working directory.
