# Codice

Codice es una aplicación de notas estilo Obsidian en la que el vault es una carpeta
normal de ficheros (Markdown, texto y adjuntos). Se sincroniza entre el ordenador
(Windows), el iPhone o iPad y un servidor propio que vive en el NAS, accesible solo
por la tailnet de Tailscale.

El protocolo de sincronización está en [`docs/protocolo.md`](docs/protocolo.md).

## Estructura

```
server/        servidor Go (codice-server): API HTTP + WebSocket, blobs, versiones y copia legible
  internal/paths/    normalización y validación de rutas
  internal/store/    persistencia (SQLite) y copia legible del vault
  internal/api/      protocolo HTTP + WebSocket
  cmd/codice-server/ arranque en modo dev o tsnet
core/          paquete @codice/core (TypeScript): sin interfaz
  src/paths/         reglas de rutas
  src/merge/         fusión a tres bandas de texto y JSON
  src/transport/     cliente HTTP + WebSocket del protocolo
  src/sync/          escáner y motor de sincronización
  src/adapters/node/ almacenamiento sobre el sistema de ficheros de Node/Electron
  src/adapters/browser/ almacenamiento OPFS + IndexedDB para la PWA
  test/              pruebas (node:test), incluidas las de integración en test/integration/
app/           paquete @codice/app (React): interfaz común de escritorio y PWA
desktop/       Electron: ventana y puente IPC (platform-desktop)
pwa/           PWA instalable en iPhone/iPad (platform-pwa)
scripts/       compilar la PWA y subirla al servidor
spec/          casos de rutas compartidos entre servidor y núcleo
docs/          protocolo y despliegue del servidor
```

## Requisitos

- Go 1.27 para el servidor.
- Node 24 para el núcleo (ejecuta TypeScript directamente).

## Ejecutar las pruebas

Servidor:

```
cd server && go vet ./... && go test ./...
```

Núcleo:

```
cd core && npm test && npm run typecheck
```

Windows no ejecuta binarios nativos desde una unidad de red. Si el repositorio está
en una y `npm` falla por arrancar en una ruta UNC,
usa Node directamente:

```
cd core && node --test "test/**/*.test.ts" && node node_modules/typescript/bin/tsc --noEmit
```

Las pruebas de integración de `core/test/integration/` compilan el servidor Go y lo
arrancan en `127.0.0.1` con datos en una carpeta temporal; no salen a la red. Si Go
no está instalado, se omiten con un mensaje claro.

Interfaz (`app`), escritorio (`desktop`) y PWA (`pwa`):

```
cd app && npm test && npm run typecheck
cd desktop && npm test
cd pwa && npm test
```

El mismo aviso de la unidad de red vale aquí: si `npm run` falla, llama a Node
directamente (`node --import ../tools/register.mjs --test "test/**/*.test.ts" "test/**/*.test.tsx"`).

## Arrancar el servidor en local

```
cd server && CODICE_MODE=dev CODICE_DATA=<carpeta temporal> go run ./cmd/codice-server
```

Escucha en `http://127.0.0.1:8787` y la API queda en
`http://127.0.0.1:8787/api/v1`. El modo `dev` no autentica a los clientes, por eso
solo permite escuchar en la máquina local. Puedes cambiar la dirección con
`CODICE_DEV_ADDR`.

## Compilar y arrancar la app

El escritorio se compila y se instala solo dentro de Sísifo, con el `scripts\build.ps1` de la raíz
del repositorio. En Ajustes (Ctrl+,) → Sincronización se fijan la URL del servidor, que por defecto está vacía, y el
nombre del dispositivo, y se vincula el vault con el del servidor.

La PWA se compila con el script de esta carpeta, que la deja en `dist\pwa`:

```
powershell -ExecutionPolicy Bypass -File scripts\build.ps1
```

### La PWA en el iPhone o iPad

La PWA se sirve desde el NAS; se sube con los pasos de `docs/despliegue-nas.md`. En
el dispositivo, con la tailnet activa:

1. Abre `https://codice.<tu-tailnet>.ts.net` en Safari.
2. Compartir → «Añadir a pantalla de inicio».
3. Ábrela desde el icono: se ejecuta a pantalla completa. En Ajustes → Sincronización
   elige el vault del servidor; las notas se descargan a OPFS y funcionan sin
   conexión (sincronizan al recuperarla).

## Compilar para el NAS

Para el Synology x86_64 (compilación cruzada, sin cgo):

```
cd server && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -o ../dist/codice-server-linux-amd64 ./cmd/codice-server
```

En el NAS corre en Docker (`deploy/compose.yaml`); pasos y actualización en
`docs/despliegue-nas.md`.

## Configuración del servidor

Variables de entorno, con sus valores por defecto:

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `CODICE_MODE` | `tsnet` | `tsnet` (tailnet) o `dev` (local) |
| `CODICE_DATA` | `./data` | carpeta de datos (base SQLite, blobs y copias legibles) |
| `CODICE_HOSTNAME` | `codice` | nombre del nodo en la tailnet |
| `CODICE_DEV_ADDR` | `127.0.0.1:8787` | dirección de escucha en modo `dev` |
| `CODICE_STATIC` | vacío | carpeta de la PWA compilada; vacío = no se sirve nada en `/` |
| `CODICE_MAX_BLOB_BYTES` | `536870912` | tamaño máximo de un blob (512 MiB) |
| `CODICE_ALLOWED_USERS` | — | logins de Tailscale autorizados, separados por comas (obligatorio en `tsnet`) |
| `TS_AUTHKEY` | — | clave de alta en la tailnet, solo la primera vez en `tsnet` |

El motor de sincronización se configura con `SyncEngineConfig` (valores por defecto
documentados en `core/src/types.ts`).
