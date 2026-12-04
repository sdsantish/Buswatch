#!/bin/sh
# Arranca la app de BUSWATCH_APP. El directorio de datos empieza vacío: cada HotConfigService toma su
# configuración de las variables de entorno del contenedor (hostnames internos de Docker) hasta que se edita en la UI.
set -e

DATA_DIR="${BUSWATCH_DATA_DIR:-/data}"
APP="${BUSWATCH_APP:-api-gateway}"
mkdir -p "$DATA_DIR"

MAIN="dist/$APP/$APP/src/main.js"
if [ ! -f "$MAIN" ]; then
  echo "[buswatch] unknown BUSWATCH_APP=$APP (no $MAIN)" >&2
  exit 1
fi
echo "[buswatch] starting $APP · data $DATA_DIR"
exec node "$MAIN"
