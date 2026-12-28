#!/bin/sh
# Arranque de codice-server en el Synology (Programador de tareas, «al arrancar», usuario root).
# Ajusta CODICE_ALLOWED_USERS y, solo la primera vez, TS_AUTHKEY. Ver docs/despliegue-nas.md.
set -eu

BASE=/volume1/codice

export CODICE_MODE=tsnet
export CODICE_DATA="$BASE/data"
export CODICE_HOSTNAME=codice
export CODICE_ALLOWED_USERS="TU_LOGIN_DE_TAILSCALE"
# Solo en el primer arranque; después bórrala de aquí (el estado de tsnet queda en CODICE_DATA).
# export TS_AUTHKEY="tskey-auth-..."

exec "$BASE/codice-server-linux-amd64" >>"$BASE/codice-server.log" 2>&1
