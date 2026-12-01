#!/bin/sh
# Primer arranque: si el directorio de datos está vacío, copia los ejemplos de /seed (estado del sandbox y
# del gateway listos para probar). La configuración de conexión no se siembra: cada HotConfigService la
# toma de las variables de entorno del contenedor (hostnames internos de Docker) hasta que se edita en la UI.
set -e

DATA_DIR="${BUSWATCH_DATA_DIR:-/data}"
APP="${BUSWATCH_APP:-api-gateway}"
mkdir -p "$DATA_DIR"

if [ -z "$(ls -A "$DATA_DIR" 2>/dev/null)" ] && [ -d /seed ]; then
  for file in /seed/*.json; do
    [ -f "$file" ] || continue
    cp "$file" "$DATA_DIR/"
    echo "[buswatch] seeded $(basename "$file")"
  done
fi

MAIN="dist/$APP/$APP/src/main.js"
if [ ! -f "$MAIN" ]; then
  echo "[buswatch] unknown BUSWATCH_APP=$APP (no $MAIN)" >&2
  exit 1
fi
echo "[buswatch] starting $APP · data $DATA_DIR"
exec node "$MAIN"
