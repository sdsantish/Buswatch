# Script de deployment para Module 9: Application Insights Live Telemetry
# Uso: .\scripts\deploy-module-9.ps1 [-Command] [command_name]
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

param(
    [Parameter(Position = 0)]
    [string]$Command = "dev"
)

function Test-CommandExists {
    param([string]$Command)
    try {
        if (Get-Command $Command -ErrorAction Stop) {
            return $true
        }
    }
    catch {
        return $false
    }
}

switch ($Command) {
    "dev" {
        Write-Host "🚀 Iniciando Module 9 en modo desarrollo..." -ForegroundColor Green
        Write-Host ""
        Write-Host "Terminal 1 - Backend (puerto 4004):" -ForegroundColor Cyan
        Write-Host "  cd be-services\svc-telemetry; npm install; npm run dev"
        Write-Host ""
        Write-Host "Terminal 2 - Frontend (puerto 5184):" -ForegroundColor Cyan
        Write-Host "  cd packages\mfe-telemetry; npm install; npm run dev"
        Write-Host ""
        Write-Host "⚠️  Abre dos terminales PowerShell y ejecuta los comandos anteriores" -ForegroundColor Yellow
    }

    "dev:backend" {
        Write-Host "🚀 Iniciando backend en modo desarrollo (puerto 4004)..." -ForegroundColor Green
        Set-Location "be-services\svc-telemetry"
        npm install
        npm run dev
    }

    "dev:frontend" {
        Write-Host "🚀 Iniciando frontend en modo desarrollo (puerto 5184)..." -ForegroundColor Green
        Set-Location "packages\mfe-telemetry"
        npm install
        npm run dev
    }

    "docker:build" {
        Write-Host "🐳 Compilando imágenes Docker..." -ForegroundColor Cyan
        docker compose -f docker-compose.module-9.yml build
        Write-Host "✅ Imágenes compiladas exitosamente" -ForegroundColor Green
    }

    "docker:up" {
        Write-Host "🐳 Levantando servicios en Docker..." -ForegroundColor Cyan
        docker compose -f docker-compose.module-9.yml up -d
        Write-Host "⏳ Esperando a que los servicios estén listos..." -ForegroundColor Yellow
        Start-Sleep -Seconds 5
        Write-Host ""
        Write-Host "✅ Servicios levantados:" -ForegroundColor Green
        Write-Host "   Backend (svc-telemetry): http://localhost:4004/api/telemetry/status" -ForegroundColor Cyan
        Write-Host "   Frontend (mfe-telemetry): http://localhost:5184" -ForegroundColor Cyan
        Write-Host ""
        Write-Host "Para ver logs: docker compose -f docker-compose.module-9.yml logs -f" -ForegroundColor Cyan
    }

    "docker:down" {
        Write-Host "🛑 Bajando servicios en Docker..." -ForegroundColor Red
        docker compose -f docker-compose.module-9.yml down
        Write-Host "✅ Servicios bajados" -ForegroundColor Green
    }

    "docker:logs" {
        Write-Host "📋 Logs en vivo (Ctrl+C para salir)..." -ForegroundColor Cyan
        docker compose -f docker-compose.module-9.yml logs -f
    }

    "docker:ps" {
        Write-Host "📦 Estado de servicios:" -ForegroundColor Cyan
        docker compose -f docker-compose.module-9.yml ps
    }

    "test:backend" {
        Write-Host "🧪 Compilando backend..." -ForegroundColor Cyan
        Set-Location "be-services\svc-telemetry"
        npm install
        npm run build
        Write-Host "✅ Backend compilado sin errores" -ForegroundColor Green
    }

    "test:frontend" {
        Write-Host "🧪 Compilando frontend..." -ForegroundColor Cyan
        Set-Location "packages\mfe-telemetry"
        npm install
        npm run build
        Write-Host "✅ Frontend compilado sin errores" -ForegroundColor Green
    }

    "test" {
        Write-Host "🧪 Compilando backend y frontend..." -ForegroundColor Cyan
        & $PSScriptRoot\deploy-module-9.ps1 -Command "test:backend"
        & $PSScriptRoot\deploy-module-9.ps1 -Command "test:frontend"
        Write-Host "✅ Compilación completada" -ForegroundColor Green
    }

    "clean" {
        Write-Host "🧹 Limpiando directorios..." -ForegroundColor Yellow
        Remove-Item -Path "be-services\svc-telemetry\node_modules" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "be-services\svc-telemetry\dist" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "packages\mfe-telemetry\node_modules" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "packages\mfe-telemetry\dist" -Recurse -Force -ErrorAction SilentlyContinue
        Write-Host "✅ Limpieza completada" -ForegroundColor Green
    }

    "curl:status" {
        Write-Host "📊 Estado del buffer de telemetría:" -ForegroundColor Cyan
        try {
            $response = Invoke-WebRequest -Uri "http://localhost:4004/api/telemetry/status" -ErrorAction Stop
            Write-Host $response.Content | ConvertFrom-Json | ConvertTo-Json
        }
        catch {
            Write-Host "❌ Error: Backend no está ejecutándose en puerto 4004" -ForegroundColor Red
        }
    }

    "curl:config" {
        Write-Host "⚙️  Configuración actual:" -ForegroundColor Cyan
        try {
            $response = Invoke-WebRequest -Uri "http://localhost:4004/api/telemetry/config" -ErrorAction Stop
            Write-Host $response.Content | ConvertFrom-Json | ConvertTo-Json
        }
        catch {
            Write-Host "❌ Error: Backend no está ejecutándose en puerto 4004" -ForegroundColor Red
        }
    }

    "curl:test-event" {
        Write-Host "📤 Enviando evento de prueba..." -ForegroundColor Cyan
        $timestamp = Get-Date -AsUTC -Format "yyyy-MM-ddTHH:mm:ss.000Z"
        $body = @{
            time = $timestamp
            iKey = "test"
            tags = @{
                "ai.operation.id" = "|test-$(Get-Random)"
                "ai.cloud.role" = "test-service"
            }
            data = @{
                baseType = "MessageData"
                baseData = @{
                    message = "Test event from PowerShell"
                    severityLevel = 1
                }
            }
        } | ConvertTo-Json

        try {
            $response = Invoke-WebRequest -Uri "http://localhost:4004/v2/track" `
                -Method POST `
                -Headers @{"Content-Type" = "application/json"} `
                -Body $body `
                -ErrorAction Stop
            Write-Host "✅ Evento enviado" -ForegroundColor Green
            Write-Host $response.Content | ConvertFrom-Json | ConvertTo-Json
        }
        catch {
            Write-Host "❌ Error: Backend no está ejecutándose" -ForegroundColor Red
        }
    }

    default {
        Write-Host "❌ Comando desconocido: $Command" -ForegroundColor Red
        Write-Host ""
        Write-Host "Comandos disponibles:" -ForegroundColor Cyan
        Write-Host "  dev              - Desarrollo con hot-reload (2 terminales)"
        Write-Host "  dev:backend      - Solo backend en desarrollo"
        Write-Host "  dev:frontend     - Solo frontend en desarrollo"
        Write-Host "  docker:build     - Compilar imágenes Docker"
        Write-Host "  docker:up        - Levantar en Docker"
        Write-Host "  docker:down      - Bajar de Docker"
        Write-Host "  docker:logs      - Ver logs"
        Write-Host "  docker:ps        - Estado de servicios"
        Write-Host "  test:backend     - Compilar y validar backend"
        Write-Host "  test:frontend    - Compilar y validar frontend"
        Write-Host "  test             - Compilar ambos"
        Write-Host "  clean            - Limpiar node_modules y dist"
        Write-Host "  curl:status      - Ver estado del buffer"
        Write-Host "  curl:config      - Ver configuración"
        Write-Host "  curl:test-event  - Enviar evento de prueba"
        Write-Host ""
        exit 1
    }
}
