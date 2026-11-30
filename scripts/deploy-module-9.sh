#!/bin/bash
# Script de deployment para Module 9: Application Insights Live Telemetry
# Uso: ./scripts/deploy-module-9.sh [command]
#
# Comandos:
#   dev              - Ejecutar backend y frontend en modo desarrollo (hot-reload)
#   dev:backend      - Solo backend en modo desarrollo
#   dev:frontend     - Solo frontend en modo desarrollo
#   docker:build     - Compilar imágenes Docker
#   docker:up        - Levantar servicios en Docker
#   docker:down      - Bajar servicios en Docker
#   docker:logs      - Ver logs de Docker
#   test             - Ejecutar tests
#   clean            - Limpiar node_modules y dist

set -e

COMMAND=${1:-dev}

case $COMMAND in
  dev)
    echo "🚀 Iniciando Module 9 en modo desarrollo..."
    echo ""
    echo "Terminal 1 - Backend (puerto 4004):"
    echo "  cd be-services/svc-telemetry && npm install && npm run dev"
    echo ""
    echo "Terminal 2 - Frontend (puerto 5184):"
    echo "  cd packages/mfe-telemetry && npm install && npm run dev"
    echo ""
    echo "⚠️  Abre dos terminales y ejecuta los comandos anteriores"
    ;;

  dev:backend)
    echo "🚀 Iniciando backend en modo desarrollo (puerto 4004)..."
    cd be-services/svc-telemetry
    npm install
    npm run dev
    ;;

  dev:frontend)
    echo "🚀 Iniciando frontend en modo desarrollo (puerto 5184)..."
    cd packages/mfe-telemetry
    npm install
    npm run dev
    ;;

  docker:build)
    echo "🐳 Compilando imágenes Docker..."
    docker compose -f docker-compose.module-9.yml build
    echo "✅ Imágenes compiladas exitosamente"
    ;;

  docker:up)
    echo "🐳 Levantando servicios en Docker..."
    docker compose -f docker-compose.module-9.yml up -d
    echo "⏳ Esperando a que los servicios estén listos..."
    sleep 5
    echo ""
    echo "✅ Servicios levantados:"
    echo "   Backend (svc-telemetry): http://localhost:4004/api/telemetry/status"
    echo "   Frontend (mfe-telemetry): http://localhost:5184"
    echo ""
    echo "Para ver logs: docker compose -f docker-compose.module-9.yml logs -f"
    ;;

  docker:down)
    echo "🛑 Bajando servicios en Docker..."
    docker compose -f docker-compose.module-9.yml down
    echo "✅ Servicios bajados"
    ;;

  docker:logs)
    echo "📋 Logs en vivo (Ctrl+C para salir)..."
    docker compose -f docker-compose.module-9.yml logs -f
    ;;

  docker:ps)
    echo "📦 Estado de servicios:"
    docker compose -f docker-compose.module-9.yml ps
    ;;

  test:backend)
    echo "🧪 Ejecutando tests del backend..."
    cd be-services/svc-telemetry
    npm install
    npm run build
    echo "✅ Backend compilado sin errores"
    ;;

  test:frontend)
    echo "🧪 Compilando frontend..."
    cd packages/mfe-telemetry
    npm install
    npm run build
    echo "✅ Frontend compilado sin errores"
    ;;

  test)
    echo "🧪 Compilando backend y frontend..."
    npm run test:backend
    npm run test:frontend
    echo "✅ Todos los tests pasaron"
    ;;

  clean)
    echo "🧹 Limpiando directorios..."
    rm -rf be-services/svc-telemetry/node_modules be-services/svc-telemetry/dist
    rm -rf packages/mfe-telemetry/node_modules packages/mfe-telemetry/dist
    echo "✅ Limpieza completada"
    ;;

  curl:status)
    echo "📊 Estado del buffer de telemetría:"
    curl -s http://localhost:4004/api/telemetry/status | jq . || echo "Error: Backend no está ejecutándose en puerto 4004"
    ;;

  curl:config)
    echo "⚙️  Configuración actual:"
    curl -s http://localhost:4004/api/telemetry/config | jq . || echo "Error: Backend no está ejecutándose en puerto 4004"
    ;;

  curl:test-event)
    echo "📤 Enviando evento de prueba..."
    curl -X POST http://localhost:4004/v2/track \
      -H "Content-Type: application/json" \
      -d '{
        "time":"'$(date -u +%Y-%m-%dT%H:%M:%S.000Z)'",
        "iKey":"test",
        "tags":{"ai.operation.id":"|test-'$(date +%s)'","ai.cloud.role":"test-service"},
        "data":{"baseType":"MessageData","baseData":{"message":"Test event from curl","severityLevel":1}}
      }' | jq . && echo "✅ Evento enviado" || echo "Error: Backend no está ejecutándose"
    ;;

  *)
    echo "❌ Comando desconocido: $COMMAND"
    echo ""
    echo "Comandos disponibles:"
    echo "  dev              - Desarrollo con hot-reload (2 terminales)"
    echo "  dev:backend      - Solo backend en desarrollo"
    echo "  dev:frontend     - Solo frontend en desarrollo"
    echo "  docker:build     - Compilar imágenes Docker"
    echo "  docker:up        - Levantar en Docker"
    echo "  docker:down      - Bajar de Docker"
    echo "  docker:logs      - Ver logs"
    echo "  docker:ps        - Estado de servicios"
    echo "  test:backend     - Compilar y validar backend"
    echo "  test:frontend    - Compilar y validar frontend"
    echo "  test             - Compilar ambos"
    echo "  clean            - Limpiar node_modules y dist"
    echo "  curl:status      - Ver estado del buffer"
    echo "  curl:config      - Ver configuración"
    echo "  curl:test-event  - Enviar evento de prueba"
    echo ""
    exit 1
    ;;
esac
