# @buswatch/mfe-sandbox

External Sandbox & Webhooks MFE — Mock APIs with dynamic scenarios, webhook dispatcher with HMAC-SHA256 signing, and live traffic inspection.

## Features

- **Mock Endpoints**: Register dynamic API endpoints with methods (GET, POST, PUT, DELETE, PATCH)
- **Scenarios**: Create multiple response scenarios per endpoint (200, 422, 500, Timeout with custom latency)
- **Webhook Dispatcher**: Send outbound webhooks with custom headers and HMAC-SHA256 signing
- **Live Traffic**: Real-time audit log of all inbound mock requests and outbound webhook dispatches
- **3-Column Layout**: Endpoints/Webhooks, Traffic Inspector, Quick Actions

## Module Federation

- **Port**: 5188
- **Route**: /sandbox
- **Shared**: @buswatch/shared-sdk, react, react-dom

## Backend API

Connected to **@buswatch/svc-sandbox** (port 4008)

- POST /api/sandbox/endpoints — Create mock endpoint
- GET /api/sandbox/endpoints — List endpoints
- DELETE /api/sandbox/endpoints/:id — Delete endpoint
- POST /api/sandbox/endpoints/:id/scenarios — Add scenario
- POST /api/sandbox/endpoints/:id/scenarios/:sid/activate — Activate scenario
- DELETE /api/sandbox/endpoints/:id/scenarios/:sid — Delete scenario
- POST /api/sandbox/webhooks — Create webhook
- GET /api/sandbox/webhooks — List webhooks
- DELETE /api/sandbox/webhooks/:id — Delete webhook
- POST /api/sandbox/webhooks/dispatch — Dispatch webhook
- GET /api/sandbox/traffic — Get traffic logs
- DELETE /api/sandbox/traffic — Clear logs
- GET /api/sandbox/status — Status

## Mock API Usage

After creating an endpoint with:
- Namespace: `external-service`
- Method: `POST`
- Path: `/v1/resource`

The mock will respond to:
```
POST http://localhost:4008/mock/external-service/v1/resource
```

With configured status code, headers, latency, and body.

## Webhook Dispatch

Create a webhook and dispatch it:
- **Target URL**: Any local service (e.g., http://localhost:3000/webhooks/event)
- **Method**: POST, PUT, or PATCH
- **Headers**: Custom headers (Authorization, X-Signature, etc.)
- **Payload**: JSON body
- **HMAC Secret**: Optional signature (creates X-Signature header)

## Styling

Dark theme with Tailwind CSS:
- Background: slate-900 (#0f172a)
- Accent: emerald-500 (#10B981)
- Accent: amber-500 (#F59E0B)
- Borders: slate-700
