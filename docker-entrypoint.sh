#!/bin/sh
# Inicialización de contenedor backend: auto-seeding de .buswatch-data/
# y arranque del api-gateway o servicio individual

set -e

BUSWATCH_DATA=${BUSWATCH_DATA_DIR:-/data}

echo "🚀 Iniciando Buswatch Backend"
echo "   Data directory: $BUSWATCH_DATA"

# Si .buswatch-data está vacío en el primer arranque, copiar config inicial
if [ ! -f "$BUSWATCH_DATA/initialized.flag" ]; then
  echo "📋 Primera inicialización: sembrando configuración inicial..."
  
  mkdir -p "$BUSWATCH_DATA"
  
  # Gateway config
  cat > "$BUSWATCH_DATA/gateway.config.json" << 'EOF'
{
  "appRegistrations": [
    {
      "clientId": "buswatch-local-dev",
      "scopes": ["api://buswatch-local-dev/.default"],
      "ttl": 3600
    }
  ],
  "apiRoutes": [
    {
      "prefix": "service-bus",
      "targetUrl": "http://buswatch-service-bus:4001"
    },
    {
      "prefix": "storage",
      "targetUrl": "http://buswatch-storage:4002"
    },
    {
      "prefix": "functions",
      "targetUrl": "http://buswatch-functions:4003"
    },
    {
      "prefix": "telemetry",
      "targetUrl": "http://buswatch-telemetry:4004"
    },
    {
      "prefix": "gateway",
      "targetUrl": "http://buswatch-gateway:4005"
    },
    {
      "prefix": "vault",
      "targetUrl": "http://buswatch-vault:4006"
    },
    {
      "prefix": "postgres",
      "targetUrl": "http://buswatch-postgres-svc:4007"
    },
    {
      "prefix": "sandbox",
      "targetUrl": "http://buswatch-sandbox:4008"
    },
    {
      "prefix": "infra",
      "targetUrl": "http://buswatch-infra:4009"
    }
  ]
}
EOF

  # Vault config
  cat > "$BUSWATCH_DATA/vault.config.json" << 'EOF'
{
  "secrets": {},
  "profiles": {},
  "featureFlags": {},
  "connectionString": "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://buswatch-azurite:10000/devstoreaccount1;QueueEndpoint=http://buswatch-azurite:10001/devstoreaccount1;TableEndpoint=http://buswatch-azurite:10002/devstoreaccount1;"
}
EOF

  # Postgres config
  cat > "$BUSWATCH_DATA/postgres.config.json" << 'EOF'
{
  "connections": [
    {
      "name": "default",
      "host": "buswatch-postgres",
      "port": 5432,
      "database": "buswatch_local",
      "user": "buswatch",
      "password": "buswatch"
    }
  ]
}
EOF

  # Service Bus config
  cat > "$BUSWATCH_DATA/servicebus.config.json" << 'EOF'
{
  "connectionString": "Endpoint=sb://buswatch-service-bus/;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true",
  "topics": [
    "orders.events",
    "collections.events",
    "ledger.events"
  ],
  "queues": [
    "orders.listener",
    "collections.listener",
    "ledger.listener"
  ]
}
EOF

  # Infra config (Docker Orchestrator)
  cat > "$BUSWATCH_DATA/infra.config.json" << 'EOF'
{
  "dockerSocket": "/var/run/docker.sock",
  "composeFiles": []
}
EOF

  # Sandbox config
  cat > "$BUSWATCH_DATA/sandbox.config.json" << 'EOF'
{
  "mocks": [],
  "scenarios": {
    "active": "default",
    "scenarios": [
      {
        "name": "default",
        "statusCode": 200,
        "latency": 0
      },
      {
        "name": "error",
        "statusCode": 500,
        "latency": 100
      }
    ]
  }
}
EOF

  # Functions config
  cat > "$BUSWATCH_DATA/functions.config.json" << 'EOF'
{
  "functionApps": []
}
EOF

  # Telemetry config
  cat > "$BUSWATCH_DATA/telemetry.config.json" << 'EOF'
{
  "ringBufferSize": 10000,
  "flushIntervalMs": 100,
  "excludeServices": [],
  "connectionString": "InstrumentationKey=buswatch-local"
}
EOF

  touch "$BUSWATCH_DATA/initialized.flag"
  echo "✅ Configuración inicial completada"
fi

# Determinar qué servicio ejecutar
SERVICE=${BUSWATCH_SERVICE:-api-gateway}

echo "🎯 Arrancando servicio: $SERVICE"
exec node "be-services/$SERVICE/dist/main.js"
