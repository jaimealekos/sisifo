# Despliegue de codice-server en NAS (Synology)

El servidor es un único binario estático que entra en la tailnet por su cuenta con `tsnet`: no usa el Tailscale del NAS, no abre puertos y sirve HTTPS válido en `https://codice.mi-tailnet.ts.net`. En el NAS corre en un contenedor de Container Manager (`alpine:3.22`, `restart: unless-stopped`) que monta el binario y la carpeta de datos.

## Dónde está

- `/volume1/docker/codice/codice-server-linux-amd64`: binario.
- `/volume1/docker/codice/compose.yaml`: copia de `deploy/compose.yaml` (usuarios autorizados en `CODICE_ALLOWED_USERS`).
- `/volume1/docker/codice/pwa/`: PWA compilada. El contenedor la monta en `/app/pwa` (solo lectura) y la sirve en `/` porque `CODICE_STATIC=/app/pwa`.
- `/volume1/docker/codice/data/`: base de datos, blobs (historial), estado del nodo de Tailscale (`tsnet/`) y `vaults/<nombre>/`, la copia legible del vault. Esa copia es de solo lectura: el servidor no lee lo que se edite ahí a mano. Inclúyela en instantáneas y Hyper Backup.

## Compilar y subir

```bash
cd server && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o ../dist/codice-server-linux-amd64 ./cmd/codice-server
```

`scp` no funciona contra el Synology (SFTP enjaulado); se copia por `ssh`:

```bash
ssh nas 'cat > /volume1/docker/codice/codice-server-linux-amd64.new' < dist/codice-server-linux-amd64
ssh nas 'cat > /volume1/docker/codice/compose.yaml' < deploy/compose.yaml
ssh nas 'cd /volume1/docker/codice && chmod +x codice-server-linux-amd64.new && mv -f codice-server-linux-amd64.new codice-server-linux-amd64 && sudo /usr/local/bin/docker compose up -d --force-recreate'
```

El binario se sube a `.new` y se renombra: con el contenedor en marcha, `cat >` sobre el binario en uso falla («Text file busy») y el contenedor seguiría con la versión vieja.

`docker` no está en el PATH de la sesión SSH: ruta completa `/usr/local/bin/docker` y `sudo`.

## Subir la PWA

La PWA se compila en Windows con `scripts/build.ps1` (`C:\repos\codice\dist\pwa`). `scp` no funciona contra el Synology; `scripts/deploy-pwa.sh` la envía por `ssh` con `tar` en tubería a un directorio nuevo `/volume1/docker/codice/pwa.new`, sustituye el anterior (`pwa.old`) y recrea el contenedor. Así no se acumulan assets viejos:

```bash
bash scripts/deploy-pwa.sh
```

El contenedor monta `/volume1/docker/codice/pwa` en `/app/pwa` (solo lectura) y sirve su `index.html` en `/` gracias a `CODICE_STATIC=/app/pwa` (`deploy/compose.yaml`). Si el volumen no está, `/` no sirve nada.

## Alta en la tailnet (solo la primera vez)

Sin `TS_AUTHKEY`, el servidor escribe en su log un enlace `https://login.tailscale.com/a/...`; al abrirlo con la cuenta de Tailscale se autoriza el nodo `codice`. El estado queda en `data/tsnet/` y no vuelve a pedirse.

```bash
ssh nas 'sudo /usr/local/bin/docker logs codice 2>&1 | tail'
```

Después, en el panel de Tailscale: Machines → codice → Disable key expiry, para que no salga de la tailnet a los 180 días.

## Vaciar el servidor

Borra todos los vaults y su historial; conserva `data/tsnet/` (autorización del nodo en Tailscale):

```bash
ssh nas 'cd /volume1/docker/codice && sudo /usr/local/bin/docker compose stop && sudo rm -rf data/blobs data/vaults data/codice.db data/codice.db-shm data/codice.db-wal && sudo /usr/local/bin/docker compose start'
```

Tras `compose stop` hay que usar `compose start`: `compose up -d` no arranca el contenedor parado.
