// Caché en disco de cada calendario: un `<calendarId>.json` por calendario.

import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { StoredResource } from '../model.ts';
import { loadJson, removeAtomic, writeAtomic } from './atomic.ts';

export interface CalendarCache {
  calendarId: string;
  ctag: string | null;
  syncedAt: number | null;
  resources: Record<string, StoredResource>; // clave = href
}

const JSON_SUFFIX = '.json';

/** Solo `[A-Za-z0-9_-]`: un calendarId con `/` o `..` no puede escapar del directorio. */
function sanitizeId(calendarId: string): string {
  return calendarId.replace(/[^A-Za-z0-9_-]/g, '_');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStoredResource(value: unknown): value is StoredResource {
  return isRecord(value)
    && typeof value.href === 'string'
    && typeof value.etag === 'string'
    && typeof value.ics === 'string';
}

function emptyCache(calendarId: string): CalendarCache {
  return { calendarId, ctag: null, syncedAt: null, resources: {} };
}

/** Reconstruye una caché desde JSON; usa el calendarId guardado y descarta lo inválido. */
function readCache(value: unknown): CalendarCache | null {
  if (!isRecord(value) || typeof value.calendarId !== 'string') return null;
  const resources: Record<string, StoredResource> = {};
  if (isRecord(value.resources)) {
    for (const [href, resource] of Object.entries(value.resources)) {
      if (isStoredResource(resource)) resources[href] = resource;
    }
  }
  return {
    calendarId: value.calendarId,
    ctag: typeof value.ctag === 'string' ? value.ctag : null,
    syncedAt: typeof value.syncedAt === 'number' ? value.syncedAt : null,
    resources,
  };
}

export class CacheStore {
  private readonly dir: string;
  private readonly caches = new Map<string, CalendarCache>();
  private revision = 0;

  private constructor(dir: string) {
    this.dir = dir;
  }

  /** Crea `dir` si hace falta y carga todos los `<id>.json`. */
  static async open(dir: string): Promise<CacheStore> {
    await mkdir(dir, { recursive: true });
    const store = new CacheStore(dir);
    for (const name of await readdir(dir)) {
      if (!name.endsWith(JSON_SUFFIX)) continue;
      const sanitized = name.slice(0, -JSON_SUFFIX.length);
      const result = await loadJson(join(dir, name));
      if (result.status !== 'ok') continue;
      const cache = readCache(result.value);
      // El nombre de fichero está saneado; solo vale si es el del calendarId real.
      if (cache === null || sanitizeId(cache.calendarId) !== sanitized) continue;
      store.caches.set(cache.calendarId, cache);
    }
    return store;
  }

  /** Caché del calendario; vacía (sin ctag ni recursos) si no existe. */
  get(calendarId: string): CalendarCache {
    const cache = this.caches.get(calendarId);
    if (cache === undefined) return emptyCache(calendarId);
    return { ...cache, resources: { ...cache.resources } };
  }

  ids(): string[] {
    return [...this.caches.keys()];
  }

  async putResource(calendarId: string, res: StoredResource): Promise<void> {
    await this.putResources(calendarId, [res]);
  }

  /** Guarda varios recursos con una sola escritura. */
  async putResources(calendarId: string, resources: readonly StoredResource[]): Promise<void> {
    const cache = this.caches.get(calendarId) ?? emptyCache(calendarId);
    for (const res of resources) cache.resources[res.href] = res;
    this.caches.set(calendarId, cache);
    await this.save(cache);
    this.revision += 1;
  }

  async removeResource(calendarId: string, href: string): Promise<void> {
    const cache = this.caches.get(calendarId);
    if (cache === undefined || !(href in cache.resources)) return;
    delete cache.resources[href];
    await this.save(cache);
    this.revision += 1;
  }

  /** Sustituye la caché entera tras una sincronización completa. */
  async replace(cache: CalendarCache): Promise<void> {
    const copy: CalendarCache = { ...cache, resources: { ...cache.resources } };
    this.caches.set(cache.calendarId, copy);
    await this.save(copy);
    this.revision += 1;
  }

  /** Borra el fichero del calendario quitado. */
  async drop(calendarId: string): Promise<void> {
    if (!this.caches.delete(calendarId)) return;
    await removeAtomic(this.file(calendarId));
    this.revision += 1;
  }

  /** Sube en cada cambio; sirve para invalidar memorias. */
  version(): number {
    return this.revision;
  }

  private file(calendarId: string): string {
    return join(this.dir, sanitizeId(calendarId) + JSON_SUFFIX);
  }

  private save(cache: CalendarCache): Promise<void> {
    return writeAtomic(this.file(cache.calendarId), JSON.stringify(cache));
  }
}
