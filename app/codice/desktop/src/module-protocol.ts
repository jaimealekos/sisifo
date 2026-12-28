// Protocolo privilegiado `codice-vault://<localId>/<ruta>`: sirve ficheros de un vault abierto.
// El esquema lo registra como privilegiado el anfitrión (a partir de `module.schemes`).

import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { AppContext } from './suite-contract.ts';
import type { VaultSession } from './host/vault-session.ts';

/** Esquema de las URL de recursos de un vault en escritorio. */
export const PROTOCOL = 'codice-vault';

/** Registra el manejador del protocolo en la sesión de la vista de la app. */
export function registerProtocol(sessions: Map<string, VaultSession>, ctx: AppContext): void {
  ctx.session.protocol.handle(PROTOCOL, async (request) => {
    const url = new URL(request.url);
    const localId = decodeURIComponent(url.hostname);
    const path = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const absolute = sessions.get(localId)?.resolveResource(path) ?? null;
    if (absolute === null) return new Response('No encontrado', { status: 404 }); // sin traducir
    const data = await readFile(absolute);
    return new Response(data, { headers: { 'Content-Type': mimeFor(absolute) } });
  });
}

function mimeFor(file: string): string {
  switch (extname(file).toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.avif':
      return 'image/avif';
    case '.bmp':
      return 'image/bmp';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}
