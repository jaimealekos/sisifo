# Protocolo de sincronización — Codice v1

Contrato entre `codice-server` (`server-api`) y el cliente (`core-transport`). Cualquier cambio aquí exige cambiar los dos lados y este documento a la vez.

## Generalidades

- Base: `https://codice.<tailnet>.ts.net/api/v1` en modo `tsnet`; `http://127.0.0.1:8787/api/v1` en modo `dev`.
- Cuerpos JSON en UTF-8, `Content-Type: application/json`. Claves en `snake_case`.
- Cabecera `X-Codice-Device: <texto>` en todas las peticiones (1–64 caracteres imprimibles, sin control). Si falta o no es válida: `400 invalid_device`. En modo `dev` es además el nombre del dispositivo que se registra; en modo `tsnet` el nombre registrado es el del nodo de Tailscale (`equipo`, `iphone-de-usuario`...).
- Identidad: en `tsnet` la da Tailscale (`WhoIs`); un usuario fuera de `CODICE_ALLOWED_USERS` recibe `403 forbidden`. No hay contraseñas.
- Identificadores de fichero (`id`) y de operación (`op_id`): UUID v4 en minúsculas, `^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`. Los genera el cliente. Otro formato: `400 invalid_id`.
- Hash: SHA-256 del contenido exacto en bytes, 64 caracteres hexadecimales en minúsculas. Otro formato: `400 invalid_hash`.
- `mtime`: milisegundos desde la época Unix, informativo (lo manda el cliente, el servidor lo guarda y lo devuelve; nunca decide nada con él).
- `seq`: entero ≥ 1 por vault, asignado por el servidor, estrictamente creciente. Cada cambio aceptado (nueva versión de un fichero) avanza `seq` en 1. `0` significa «antes de todo».
- `version`: entero ≥ 1 por fichero; la primera versión es 1 y cada cambio aceptado suma 1. `base_version: 0` significa «crear».
- Nombre de vault: `^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$` y sin espacio final. Otro: `400 invalid_vault_name`. Vault inexistente: `404 vault_not_found`.

## Errores

Todo error responde con su código HTTP y el cuerpo:

```json
{ "code": "version_conflict", "message": "texto en castellano para el registro", "current": { ... } }
```

`current` (un `File`) solo aparece en `version_conflict` y `path_conflict`. Códigos:

| HTTP | code | Cuándo |
|---|---|---|
| 400 | `invalid_device`, `invalid_id`, `invalid_hash`, `invalid_vault_name`, `invalid_json`, `invalid_request` | Entrada mal formada. `invalid_request`: falta un campo o tiene un tipo o valor imposible (`base_version` < 0, `size` < 0, `limit` fuera de 1–1000). |
| 400 | `hash_mismatch` | El SHA-256 del blob subido no coincide con el de la URL. |
| 403 | `forbidden` | Usuario de Tailscale no autorizado. |
| 404 | `vault_not_found`, `file_not_found`, `blob_not_found` | No existe. |
| 409 | `vault_exists` | Ya hay un vault con ese nombre (sin distinguir mayúsculas). |
| 409 | `version_conflict` | `base_version` no es la versión actual del fichero (o el `id` ya existe y se pidió crear). |
| 409 | `path_conflict` | Otro fichero vivo ocupa ya esa ruta (comparación por clave de ruta). |
| 412 | `blob_missing` | El `hash` del `PUT` no está en el almacén de blobs: súbelo antes. |
| 413 | `too_large` | Blob mayor que `CODICE_MAX_BLOB_BYTES`. |
| 422 | `invalid_path` | Ruta que no cumple las reglas del contrato. `message` dice qué regla. |
| 500 | `internal` | Fallo del servidor; el detalle va al registro, no a la respuesta. |

## Tipos

```
File {
  id: string, path: string, version: int, hash: string, size: int,
  deleted: bool, mtime: int, device: string, seq: int
}
Version {
  version: int, path: string, hash: string, size: int, deleted: bool,
  mtime: int, device: string, seq: int, created_at: int   // created_at: ms Unix, hora del servidor
}
VaultInfo { name: string, seq: int, files: int }          // files: ficheros vivos (no borrados)
```

`File` es el estado actual de un fichero. Un fichero borrado sigue existiendo con `deleted: true` (lápida): conserva `id`, última `path`, `hash` y versiones.

## Endpoints

### `GET /whoami`
`200 { "user": string, "device": string, "mode": "tsnet" | "dev" }`. En `dev`, `user` = `"dev"`.

### `GET /vaults`
`200 { "vaults": [VaultInfo] }` ordenados por nombre.

### `POST /vaults`
Cuerpo `{ "name": string }`. `201 VaultInfo` (con `seq: 0, files: 0`). Errores: `invalid_vault_name`, `vault_exists`.

### `DELETE /vaults/{vault}`
`204` sin cuerpo. Borra el vault, sus ficheros, versiones y `op_id`, su copia legible y cierra sus WebSocket. Los blobs son globales y no se tocan. Errores: `vault_not_found`. Recrear el vault con el mismo nombre empieza en `seq 0`.

### `GET /vaults/{vault}/changes?since=<seq>&limit=<n>`
`since` por defecto 0, `limit` por defecto 500, máximo 1000.
Devuelve el **estado actual** de cada fichero cuyo último cambio tiene `seq > since`, una sola vez por fichero, ordenados por `seq` ascendente:

```json
{ "changes": [File], "seq": 1234, "more": false, "head": 1240 }
```

- `seq`: el `seq` del último elemento de `changes`, o `since` si está vacío. El cliente lo usa como siguiente `since`.
- `more`: `true` si había más de `limit` ficheros pendientes.
- `head`: `seq` actual del vault.
- Con `since=0` devuelve el vault entero, lápidas incluidas.

### `GET /vaults/{vault}/files/{id}`
`200 File`. Errores: `invalid_id`, `file_not_found`.

### `PUT /vaults/{vault}/files/{id}`
Crea, modifica, mueve o resucita un fichero. Cuerpo:

```json
{ "op_id": "uuid", "base_version": 3, "path": "Proyectos/Codice.md", "hash": "...", "size": 1234, "mtime": 1790000000000 }
```

Reglas, en este orden:
1. Validación de formato (`invalid_*`, `invalid_path`) y vault (`vault_not_found`).
2. Idempotencia: si `op_id` ya se aplicó con éxito en este vault, responde exactamente la misma respuesta `200` guardada, sin mirar el resto del cuerpo.
3. `hash` debe existir en el almacén: si no, `412 blob_missing`.
4. Versión:
   - Fichero inexistente con `base_version: 0`: se crea.
   - Fichero inexistente con `base_version` ≠ 0: `404 file_not_found`.
   - Fichero existente (vivo o lápida): `base_version` debe ser igual a su `version` actual; si no (incluido `0`), `409 version_conflict` con `current`.
5. Ruta: si otro fichero vivo con distinto `id` tiene la misma clave de ruta, `409 path_conflict` con `current` = ese otro fichero.
6. Sin cambios: si el fichero existe, no está borrado y `path` y `hash` son idénticos a los actuales, responde `200` con el estado actual sin crear versión ni avanzar `seq` (no se guarda el `op_id`).
7. Se acepta: `version` = actual + 1 (1 si se crea), `deleted: false`, nuevo `seq`, se guarda la versión en el historial, se guarda el `op_id` con la respuesta, se actualiza la copia legible y se avisa por WebSocket.

Respuesta `200 { "file": File }`.

Un `PUT` sobre una lápida con `base_version` = su versión la resucita (con la ruta y el hash del cuerpo).

### `DELETE /vaults/{vault}/files/{id}`
Cuerpo `{ "op_id": "uuid", "base_version": 4 }`.
1. Validación y vault. 2. Idempotencia por `op_id` como en `PUT`. 3. Inexistente → `404 file_not_found`. 4. `base_version` ≠ versión actual → `409 version_conflict` con `current`. 5. Ya borrado (y versión coincide) → `200` con el estado actual, sin versión nueva. 6. Se acepta: nueva versión con `deleted: true`, misma `path` y `hash` que la anterior, nuevo `seq`, historial, `op_id`, copia legible (se quita el fichero) y aviso.

Respuesta `200 { "file": File }`.

### `GET /vaults/{vault}/files/{id}/versions`
`200 { "versions": [Version] }`, de la más reciente a la más antigua. Errores: `invalid_id`, `file_not_found`. Restaurar una versión = `PUT` normal con su `hash` (el blob ya existe).

### Blobs: `/blobs/{hash}` (globales, compartidos por todos los vaults)
- `HEAD /blobs/{hash}` → `200` (con `Content-Length`) o `404` sin cuerpo.
- `GET /blobs/{hash}` → `200` con los bytes, `Content-Type: application/octet-stream`; `404 blob_not_found`.
- `PUT /blobs/{hash}` con los bytes en crudo → `201` si se creó, `200` si ya existía (el cuerpo se lee y se descarta). Errores: `invalid_hash`, `hash_mismatch` (no se guarda nada), `too_large` (se corta la lectura al pasar el límite).

### WebSocket `GET /vaults/{vault}/events`
- Mismas cabeceras e identidad que el resto (en navegador no se pueden poner cabeceras en un WebSocket: se acepta también el parámetro `?device=<texto>` como sustituto de `X-Codice-Device`, con la misma validación).
- Al conectar, el servidor manda `{"type":"head","seq":N}` con el `seq` actual, y lo repite tras cada cambio aceptado en ese vault (puede agrupar varios cambios en un solo mensaje con el último `seq`).
- El cliente no manda mensajes. El servidor manda ping de WebSocket cada 30 s y cierra la conexión si no hay respuesta en 10 s.
- El aviso solo dice «hay cambios hasta N»; el cliente los pide con `/changes`.

### Estáticos
Si `CODICE_STATIC` no está vacío, cualquier `GET` fuera de `/api/` sirve ese directorio; ruta inexistente sin extensión → `index.html` (aplicación de una página).
