#!/usr/bin/env bash
# Sube la PWA compilada al NAS sustituyendo la carpeta entera, para que no se
# acumulen assets viejos (docs/despliegue-nas.md, «Subir la PWA»).
set -euo pipefail

NAS=nas
REMOTE=/volume1/docker/codice
DIST=dist/pwa

if [ ! -f "$DIST/index.html" ]; then
  echo "No se encuentra $DIST/index.html. Compila la PWA con scripts/build.ps1." >&2
  exit 1
fi

# 1. Envía la PWA a un directorio nuevo y limpio.
ssh "$NAS" "rm -rf $REMOTE/pwa.new && mkdir -p $REMOTE/pwa.new"
tar -C "$DIST" -cf - . | ssh "$NAS" "tar -C $REMOTE/pwa.new -xf -"

# 2. Sustituye el directorio servido; el anterior se borra al final.
ssh "$NAS" "rm -rf $REMOTE/pwa.old; mv $REMOTE/pwa $REMOTE/pwa.old; mv $REMOTE/pwa.new $REMOTE/pwa; rm -rf $REMOTE/pwa.old"

# 3. Recrea el contenedor para que monte la PWA nueva.
ssh "$NAS" "sudo /usr/local/bin/docker compose -f $REMOTE/compose.yaml up -d --force-recreate"
