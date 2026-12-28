// Service worker de la PWA: app shell, recursos con hash, API siempre en red y
// ficheros del vault servidos desde OPFS.

import { classifyRequest, mimeType, type SwRoute } from './sw-routes.ts';
import { SKIP_WAITING_MESSAGE } from './sw-update.ts';

interface SwExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}

interface SwMessageEvent {
  data?: unknown;
}

interface SwClient {
  postMessage(message: unknown): void;
}

/** Ámbito del service worker; se inyecta para poder probarlo sin navegador. */
export interface SwScope {
  __CODICE_ASSETS?: string[];
  location: { origin: string };
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(options?: { type?: string }): Promise<SwClient[]>;
  };
}

const APP_SHELL_URL = '/';
const CACHE_VERSION = (globalThis as { __CODICE_VERSION__?: string }).__CODICE_VERSION__ ?? 'dev';

/** Tiempo máximo que el app shell espera a la red antes de caer a la caché: 4 s. */
const NETWORK_FIRST_TIMEOUT_MS = 4000;

function cacheName(): string {
  return `codice-pwa-${CACHE_VERSION}`;
}

/** Responde un fichero de OPFS (`vaults/<localId>/<ruta>`): 404 si no existe y 500 ante cualquier otro fallo. */
async function serveVaultFile(localId: string, path: string): Promise<Response> {
  try {
    const root = await navigator.storage.getDirectory();
    const vaults = await root.getDirectoryHandle('vaults');
    const vault = await vaults.getDirectoryHandle(localId);
    const segments = path.split('/');
    let dir = vault;
    for (const segment of segments.slice(0, -1)) dir = await dir.getDirectoryHandle(segment);
    const file = await (await dir.getFileHandle(segments[segments.length - 1] as string)).getFile();
    return new Response(await file.arrayBuffer(), { headers: { 'Content-Type': mimeType(path) } });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return new Response('No existe el fichero en el vault.', { status: 404 }); // sin traducir
    }
    console.error('No se pudo servir el fichero del vault desde OPFS:', error);
    return new Response('No se pudo leer el fichero del vault.', { status: 500 }); // sin traducir
  }
}

/** Recursos con hash: caché primero y, si falta, red y se guarda. */
async function cacheFirst(request: Request): Promise<Response> {
  const cached = await caches.match(request);
  if (cached !== undefined) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(cacheName());
    await cache.put(request, response.clone());
  }
  return response;
}

/** App shell: red primero con caída a la copia cacheada; si la red tarda más de 4 s, usa la caché. */
async function networkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(cacheName());
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), NETWORK_FIRST_TIMEOUT_MS);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    const cached = (await cache.match(request)) ?? (await cache.match(APP_SHELL_URL));
    if (cached !== undefined) return cached;
    return new Response('Sin conexión.', { status: 503 }); // sin traducir
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function handleFetch(sw: SwScope, event: SwFetchEvent): void {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Otro origen: no es asunto del service worker, lo gestiona el navegador.
  if (url.origin !== sw.location.origin) return;
  const route: SwRoute = classifyRequest(url, sw.location.origin);
  switch (route.kind) {
    case 'api':
      // El API nunca se intercepta ni se cachea.
      return;
    case 'vault-file':
      event.respondWith(serveVaultFile(route.localId, route.path));
      return;
    case 'asset':
      event.respondWith(cacheFirst(event.request));
      return;
    case 'app-shell':
      event.respondWith(networkFirst(event.request));
      return;
  }
}

/** Registra los listeners del service worker. `sw.ts` la llama con `self`; las pruebas, con un doble. */
export function registerServiceWorker(sw: SwScope): void {
  sw.addEventListener('install', (event) => {
    // Sin skipWaiting: la versión nueva espera a que la página pida el cambio.
    event.waitUntil(caches.open(cacheName()).then((cache) => cache.addAll([APP_SHELL_URL, ...(sw.__CODICE_ASSETS ?? [])])));
  });

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.filter((key) => key !== cacheName()).map((key) => caches.delete(key))))
        .then(() => sw.clients.claim()),
    );
  });

  sw.addEventListener('fetch', (event) => handleFetch(sw, event));

  sw.addEventListener('message', (event) => {
    const data = event.data;
    if (data !== null && typeof data === 'object' && (data as { type?: unknown }).type === SKIP_WAITING_MESSAGE.type) {
      void sw.skipWaiting();
    }
  });
}

if (typeof self !== 'undefined') {
  registerServiceWorker(self as unknown as SwScope);
}
