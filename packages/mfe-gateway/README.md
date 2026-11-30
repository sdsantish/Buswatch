# @buswatch/mfe-gateway

Entra ID & APIM Gateway MFE — OAuth2/OIDC with RSA-2048 JWT signing, reverse proxy with subscription key validation, and live audit logs.

## Features

- **App Registrations**: Register OAuth2 applications with client ID, secret, scopes
- **API Routes**: Configure reverse proxy routes with target URLs
- **Subscription Keys**: Manage subscription keys for API access
- **Live Traffic**: Real-time audit log of issued tokens and proxied requests
- **3-Column Layout**: Apps/Routes, Traffic, Subscription Keys

## Module Federation

- **Port**: 5185
- **Route**: /gateway
- **Shared**: @buswatch/shared-sdk, react, react-dom

## Backend API

Connected to **@buswatch/svc-gateway** (port 4005)

- POST /api/gateway/apps — Register app
- GET /api/gateway/apps — List apps
- DELETE /api/gateway/apps/:id — Delete app
- POST /api/gateway/routes — Create route
- GET /api/gateway/routes — List routes
- DELETE /api/gateway/routes/:id — Delete route
- POST /api/gateway/subscriptions — Create subscription key
- GET /api/gateway/subscriptions — List keys
- DELETE /api/gateway/subscriptions/:id — Revoke key
- GET /api/gateway/audit — Audit log
- GET /api/gateway/status — Status

## Styling

Dark theme with Tailwind CSS:
- Background: slate-900 (#0f172a)
- Accent: emerald-500 (#10B981)
- Borders: slate-700
