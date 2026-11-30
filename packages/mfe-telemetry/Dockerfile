# Dockerfile para mfe-telemetry
# Build multistage: compile TypeScript → producción con Vite
# Ejecutar desde raíz del proyecto:
#   docker build -f packages/mfe-telemetry/Dockerfile -t buswatch-mfe-telemetry:latest .

FROM node:24-alpine AS base
RUN npm install --global pnpm@12.6.0
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter @buswatch/mfe-telemetry
WORKDIR /repo/packages/mfe-telemetry
RUN pnpm run build

FROM base AS production
# Install a lightweight HTTP server for serving the MFE
RUN npm install --global http-server
COPY --from=build /repo/packages/mfe-telemetry/dist /app
WORKDIR /app
EXPOSE 5184
CMD ["http-server", "-p", "5184", "--gzip", "-c-1"]
