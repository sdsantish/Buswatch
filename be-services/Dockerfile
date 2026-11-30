# Imagen de cualquier aplicación del monorepo Nest. Build context: raíz de azure-local.
#   docker build -f be-services/Dockerfile --build-arg APP=api-gateway .
#   docker build -f be-services/Dockerfile --build-arg APP=svc-service-bus .
ARG APP=api-gateway

FROM node:24-alpine AS base
RUN npm install --global pnpm@12.6.0
WORKDIR /repo

FROM base AS build
ARG APP
COPY . .
RUN pnpm install --frozen-lockfile --filter @buswatch/be-services
RUN cd be-services && pnpm exec nest build ${APP}

FROM base AS production
ARG APP
ENV NODE_ENV=production APP=${APP}
# docker compose para DockerOrchestratorService.composeUp (con /var/run/docker.sock montado).
RUN apk add --no-cache docker-cli docker-cli-compose
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter @buswatch/be-services
COPY --from=build /repo/be-services/dist be-services/dist
WORKDIR /repo/be-services
CMD ["sh", "-c", "node dist/$APP/$APP/src/main.js"]
