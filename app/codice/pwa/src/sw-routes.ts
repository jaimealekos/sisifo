// Clasificación pura de peticiones y tipos MIME para el service worker de la PWA.
// Lo usa sw.ts; se prueba sin navegador.

export type SwRoute =
  | { kind: 'vault-file'; localId: string; path: string }
  | { kind: 'app-shell' }
  | { kind: 'api' }
  | { kind: 'asset' };

const VAULT_FILE_PREFIX = '/vault-file/';
const ASSET_PREFIX = '/assets/';

/** Tipos MIME de los ficheros que sirve la PWA; el resto cae en octet-stream. */
const MIME_TYPES: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain',
  md: 'text/markdown',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
};

/** Decodifica sin lanzar; null si el porcentaje está mal formado. */
function decode(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

/** true si la ruta decodificada intenta salir de su carpeta o trae bytes nulos. */
function isUnsafe(decoded: string): boolean {
  if (decoded.includes('\0')) return true;
  return decoded.split('/').some((segment) => segment === '..' || segment === '.');
}

/**
 * Decide qué hacer con una petición del service worker.
 * `asset` también significa «no se intercepta» para peticiones de otro origen.
 */
export function classifyRequest(url: URL, origin: string): SwRoute {
  if (url.origin !== origin) return { kind: 'asset' };
  const pathname = url.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) return { kind: 'api' };

  if (pathname.startsWith(VAULT_FILE_PREFIX)) {
    const rest = pathname.slice(VAULT_FILE_PREFIX.length);
    const slash = rest.indexOf('/');
    const localId = slash === -1 ? rest : rest.slice(0, slash);
    const encodedPath = slash === -1 ? '' : rest.slice(slash + 1);
    const path = decode(encodedPath);
    if (localId === '' || path === null || path === '' || isUnsafe(path)) return { kind: 'api' };
    return { kind: 'vault-file', localId, path };
  }

  if (pathname.startsWith(ASSET_PREFIX)) return { kind: 'asset' };

  const decoded = decode(pathname);
  if (decoded === null || isUnsafe(decoded)) return { kind: 'api' };
  return { kind: 'app-shell' };
}

/** Tipo MIME por extensión (sin distinguir mayúsculas). */
export function mimeType(path: string): string {
  const dot = path.lastIndexOf('.');
  if (dot === -1) return 'application/octet-stream';
  const extension = path.slice(dot + 1).toLowerCase();
  return MIME_TYPES[extension] ?? 'application/octet-stream';
}
