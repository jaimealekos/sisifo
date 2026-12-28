// Fotos de contactos: copia en <dataDir>/photos/, índice en memoria y descarga.
// Un fichero por dirección con el sha256 de la URL como nombre; el identificador
// que se publica es el sha256 de la URL data: guardada.

import { createHash } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadJson, removeAtomic, writeAtomic } from '../../../core/src/store/atomic.ts';

const GROUP_SIZE = 8;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const JSON_SUFFIX = '.json';
const DATA_PREFIX = 'data:';
const ALLOWED_HOST_SUFFIX = '.googleusercontent.com';

export type FetchPhoto = (url: string, signal: AbortSignal) => Promise<{ type: string; bytes: Uint8Array }>;

interface PhotoEntry {
  url: string;
  data: string;
  id: string;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isAllowedUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:' && host.endsWith(ALLOWED_HOST_SUFFIX);
}

function normalizeImageType(value: string): string | null {
  const mediaType = value.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!mediaType.startsWith('image/') || mediaType.includes('svg')) return null;
  return mediaType;
}

/** Descarga real: sin redirecciones y sin leer más de lo admitido. */
export async function downloadPhoto(
  url: string,
  signal: AbortSignal,
): Promise<{ type: string; bytes: Uint8Array }> {
  const response = await fetch(url, { redirect: 'error', signal });
  if (!response.ok || response.body === null) {
    throw new Error(`La descarga falló (${response.status}).`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_PHOTO_BYTES) throw new Error('La foto supera el tamaño máximo.');
    chunks.push(chunk);
  }
  return { type: response.headers.get('content-type') ?? '', bytes: Buffer.concat(chunks) };
}

export class PhotoStore {
  readonly #dir: string;
  readonly #fetchPhoto: FetchPhoto;
  readonly #byUrl = new Map<string, PhotoEntry>();
  readonly #byId = new Map<string, string>();
  readonly #dataIds = new Map<string, string>();
  /** Leídas del disco y aún sin comprobar con el servidor en esta sesión. */
  readonly #unreviewed = new Set<string>();
  #tail: Promise<void> = Promise.resolve();

  private constructor(dir: string, fetchPhoto: FetchPhoto) {
    this.#dir = dir;
    this.#fetchPhoto = fetchPhoto;
  }

  /** Lee todos los ficheros válidos de `dir` a memoria; crea la carpeta si falta. */
  static async open(dir: string, fetchPhoto: FetchPhoto): Promise<PhotoStore> {
    await mkdir(dir, { recursive: true });
    const store = new PhotoStore(dir, fetchPhoto);
    for (const name of await readdir(dir)) {
      if (!name.endsWith(JSON_SUFFIX)) continue;
      const file = join(dir, name);
      const result = await loadJson(file);
      if (result.status !== 'ok') continue;
      const raw = asRecord(result.value);
      if (raw === null || typeof raw['url'] !== 'string' || typeof raw['data'] !== 'string') continue;
      if (!isAllowedUrl(raw['url']) || !raw['data'].startsWith(DATA_PREFIX)) continue;
      if (name !== sha256(raw['url']) + JSON_SUFFIX) continue;
      store.#remember(raw['url'], raw['data']);
      store.#unreviewed.add(raw['url']);
    }
    return store;
  }

  /** Identificador del contenido de la foto; null si no está disponible en disco. */
  idOf(source: string | null): string | null {
    if (source === null) return null;
    if (source.startsWith(DATA_PREFIX)) {
      let id = this.#dataIds.get(source);
      if (id === undefined) {
        id = sha256(source);
        this.#dataIds.set(source, id);
      }
      this.#byId.set(id, source);
      return id;
    }
    return this.#byUrl.get(source)?.id ?? null;
  }

  /** URL data: de cada identificador conocido; los desconocidos se omiten. */
  data(ids: readonly string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const id of ids) {
      const value = this.#byId.get(id);
      if (value !== undefined) out[id] = value;
    }
    return out;
  }

  /**
   * Baja las fotos que faltan y revisa las guardadas que aún no se han comprobado en esta sesión,
   * en grupos de 8. `onChange` se llama tras cada grupo con algún cambio.
   */
  refresh(
    sources: readonly string[],
    onChange: () => void,
    stopped: () => boolean,
  ): Promise<void> {
    return this.#exclusive(() => this.#doRefresh(sources, onChange, stopped));
  }

  /** Borra de memoria y de disco las fotos que ya no usa nadie; `sources` se lee al llegar su turno. */
  prune(sources: () => readonly string[]): Promise<void> {
    return this.#exclusive(() => this.#doPrune(sources()));
  }

  async #doRefresh(
    sources: readonly string[],
    onChange: () => void,
    stopped: () => boolean,
  ): Promise<void> {
    const active = new Set<string>();
    const urls: string[] = [];
    for (const source of sources) {
      if (typeof source !== 'string' || source === '' || active.has(source)) continue;
      if (source.startsWith(DATA_PREFIX)) {
        active.add(source);
        continue;
      }
      if (!isAllowedUrl(source)) continue;
      active.add(source);
      urls.push(source);
    }
    const missing = urls.filter((url) => !this.#byUrl.has(url));
    const review = urls.filter((url) => this.#unreviewed.has(url));
    const queue = [...missing, ...review];
    let failures = 0;
    let interrupted = false;

    for (let start = 0; start < queue.length; start += GROUP_SIZE) {
      if (stopped()) {
        interrupted = true;
        break;
      }
      const group = queue.slice(start, start + GROUP_SIZE);
      const results = await Promise.all(group.map(async (url) => {
        try {
          return { url, data: await this.#download(url) };
        } catch {
          failures += 1;
          return null;
        }
      }));
      if (stopped()) {
        interrupted = true;
        break;
      }
      let changed = false;
      for (const result of results) {
        if (result === null) continue;
        this.#unreviewed.delete(result.url);
        const previous = this.#byUrl.get(result.url);
        if (previous !== undefined && previous.data === result.data) continue;
        await this.#saveEntry(result.url, result.data);
        changed = true;
      }
      if (changed) onChange();
    }

    if (!interrupted && failures > 0) {
      console.warn(`Contactos: no se pudieron descargar ${failures} fotos en esta ronda.`);
    }
  }

  async #doPrune(sources: readonly string[]): Promise<void> {
    const active = new Set(sources);
    // La memoria se limpia sin esperas: un snapshot intermedio puede añadir fotos `data:`.
    for (const url of [...this.#byUrl.keys()]) {
      if (active.has(url)) continue;
      this.#byUrl.delete(url);
      this.#unreviewed.delete(url);
    }
    for (const source of [...this.#dataIds.keys()]) {
      if (!active.has(source)) this.#dataIds.delete(source);
    }
    this.#rebuildIds();

    const keep = new Set<string>();
    for (const source of active) {
      if (isAllowedUrl(source)) keep.add(sha256(source) + JSON_SUFFIX);
    }
    for (const name of await readdir(this.#dir)) {
      if (!keep.has(name)) await removeAtomic(join(this.#dir, name));
    }
  }

  async #download(url: string): Promise<string> {
    const response = await this.#fetchPhoto(url, AbortSignal.timeout(FETCH_TIMEOUT_MS));
    const type = normalizeImageType(response.type);
    if (type === null) throw new Error('La foto no es una imagen admitida.');
    if (response.bytes.byteLength > MAX_PHOTO_BYTES) throw new Error('La foto supera el tamaño máximo.');
    return `${DATA_PREFIX}${type};base64,${Buffer.from(response.bytes).toString('base64')}`;
  }

  async #saveEntry(url: string, data: string): Promise<void> {
    const previous = this.#byUrl.get(url);
    await writeAtomic(this.#photoFile(url), JSON.stringify({ url, data }));
    this.#remember(url, data);
    if (previous !== undefined && previous.id !== this.#byUrl.get(url)?.id) {
      this.#dropIdIfUnused(previous.id);
    }
  }

  #remember(url: string, data: string): PhotoEntry {
    const id = sha256(data);
    const entry: PhotoEntry = { url, data, id };
    this.#byUrl.set(url, entry);
    this.#byId.set(id, data);
    return entry;
  }

  #dropIdIfUnused(id: string): void {
    for (const entry of this.#byUrl.values()) {
      if (entry.id === id) return;
    }
    for (const value of this.#dataIds.values()) {
      if (value === id) return;
    }
    this.#byId.delete(id);
  }

  #rebuildIds(): void {
    this.#byId.clear();
    for (const entry of this.#byUrl.values()) this.#byId.set(entry.id, entry.data);
    for (const [source, id] of this.#dataIds) this.#byId.set(id, source);
  }

  #photoFile(url: string): string {
    return join(this.#dir, sha256(url) + JSON_SUFFIX);
  }

  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(task);
    this.#tail = run.then(() => undefined, () => undefined);
    return run;
  }
}
