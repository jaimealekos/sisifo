// Caché en disco de cada libreta y de los conflictos pendientes de resolver.

import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ContactFields, Labeled, PostalAddress, StoredContact } from '../model.ts';
import { loadJson, quarantineFile, removeAtomic, writeAtomic } from './atomic.ts';
import { sameFields } from './compare.ts';

export interface ContactConflict {
  id: string;
  bookId: string;
  remoteId: string;
  name: string;
  base: ContactFields;
  localFields: ContactFields;
  at: number;
}

interface BookCache {
  bookId: string;
  syncedAt: number | null;
  contacts: Record<string, StoredContact>;
}

const JSON_SUFFIX = '.json';

/** Solo `[A-Za-z0-9_-]`: un bookId con `/` o `..` no puede escapar del directorio. */
function sanitizeId(bookId: string): string {
  return bookId.replace(/[^A-Za-z0-9_-]/g, '_');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isLabeled(value: unknown): value is Labeled {
  return isRecord(value)
    && typeof value.value === 'string'
    && typeof value.kind === 'string'
    && isNullableString(value.label);
}

function isPostalAddress(value: unknown): value is PostalAddress {
  return isRecord(value)
    && typeof value.street === 'string'
    && typeof value.city === 'string'
    && typeof value.region === 'string'
    && typeof value.postalCode === 'string'
    && typeof value.country === 'string'
    && typeof value.kind === 'string'
    && isNullableString(value.label);
}

function isBirthday(value: unknown): boolean {
  if (value === null) return true;
  return isRecord(value)
    && (value.year === null || typeof value.year === 'number')
    && typeof value.month === 'number'
    && typeof value.day === 'number';
}

export function isContactFields(value: unknown): value is ContactFields {
  if (!isRecord(value)) return false;
  return typeof value.givenName === 'string'
    && typeof value.familyName === 'string'
    && typeof value.displayName === 'string'
    && typeof value.nickname === 'string'
    && typeof value.company === 'string'
    && typeof value.department === 'string'
    && typeof value.jobTitle === 'string'
    && Array.isArray(value.emails) && value.emails.every(isLabeled)
    && Array.isArray(value.phones) && value.phones.every(isLabeled)
    && Array.isArray(value.urls) && value.urls.every(isLabeled)
    && Array.isArray(value.addresses) && value.addresses.every(isPostalAddress)
    && isBirthday(value.birthday)
    && typeof value.notes === 'string'
    && Array.isArray(value.groups) && value.groups.every((group) => typeof group === 'string');
}

function isStoredContact(value: unknown): value is StoredContact {
  return isRecord(value)
    && typeof value.bookId === 'string'
    && typeof value.remoteId === 'string'
    && isNullableString(value.version)
    && typeof value.raw === 'string'
    && isContactFields(value.fields)
    && isNullableString(value.photo);
}

function isContactConflict(value: unknown): value is ContactConflict {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.bookId === 'string'
    && typeof value.remoteId === 'string'
    && typeof value.name === 'string'
    && isContactFields(value.base)
    && isContactFields(value.localFields)
    && typeof value.at === 'number';
}

function emptyCache(bookId: string): BookCache {
  return { bookId, syncedAt: null, contacts: {} };
}

/** Reconstruye una caché desde JSON; descarta contactos con formato inválido. */
function readCache(value: unknown): BookCache | null {
  if (!isRecord(value) || typeof value.bookId !== 'string' || !isRecord(value.contacts)) return null;
  const bookId = value.bookId;
  const contacts: Record<string, StoredContact> = {};
  for (const [remoteId, contact] of Object.entries(value.contacts)) {
    if (isStoredContact(contact) && contact.remoteId === remoteId) {
      contacts[remoteId] = { ...contact, bookId };
    }
  }
  return {
    bookId,
    syncedAt: typeof value.syncedAt === 'number' ? value.syncedAt : null,
    contacts,
  };
}

export class CacheStore {
  private readonly dir: string;
  private readonly caches = new Map<string, BookCache>();

  private constructor(dir: string) {
    this.dir = dir;
  }

  /** Crea `dir` si hace falta y carga todas las libretas `<id>.json`. */
  static async open(dir: string): Promise<CacheStore> {
    await mkdir(dir, { recursive: true });
    const store = new CacheStore(dir);
    for (const name of await readdir(dir)) {
      if (!name.endsWith(JSON_SUFFIX)) continue;
      const sanitized = name.slice(0, -JSON_SUFFIX.length);
      const file = join(dir, name);
      const result = await loadJson(file);
      if (result.status !== 'ok') continue;
      const cache = readCache(result.value);
      if (cache === null) {
        await quarantineFile(file);
        continue;
      }
      if (sanitizeId(cache.bookId) !== sanitized) continue;
      store.caches.set(cache.bookId, cache);
    }
    return store;
  }

  /** Copia de la libreta; vacía si no existe. */
  get(bookId: string): BookCache {
    const cache = this.caches.get(bookId);
    if (cache === undefined) return emptyCache(bookId);
    return structuredClone(cache);
  }

  async putContact(bookId: string, contact: StoredContact): Promise<void> {
    const cache = this.caches.get(bookId) ?? emptyCache(bookId);
    cache.contacts[contact.remoteId] = structuredClone(contact);
    this.caches.set(bookId, cache);
    await this.save(cache);
  }

  async removeContact(bookId: string, remoteId: string): Promise<boolean> {
    const cache = this.caches.get(bookId);
    if (cache === undefined || !(remoteId in cache.contacts)) return false;
    delete cache.contacts[remoteId];
    await this.save(cache);
    return true;
  }

  /** Sustituye la libreta entera tras la bajada de un libro. */
  async replace(bookId: string, contacts: Record<string, StoredContact>, syncedAt: number): Promise<void> {
    const cache: BookCache = {
      bookId,
      syncedAt,
      contacts: structuredClone(contacts),
    };
    this.caches.set(bookId, cache);
    await this.save(cache);
  }

  /** Borra el fichero de la libreta quitada. */
  async drop(bookId: string): Promise<void> {
    if (!this.caches.delete(bookId)) return;
    await removeAtomic(this.file(bookId));
  }

  private file(bookId: string): string {
    return join(this.dir, sanitizeId(bookId) + JSON_SUFFIX);
  }

  private save(cache: BookCache): Promise<void> {
    return writeAtomic(this.file(cache.bookId), JSON.stringify(cache));
  }
}

export class ConflictStore {
  private readonly file: string;
  private readonly items: ContactConflict[];

  private constructor(file: string, items: ContactConflict[]) {
    this.file = file;
    this.items = items;
  }

  static async open(file: string): Promise<ConflictStore> {
    const result = await loadJson(file);
    if (result.status === 'corrupt') {
      console.warn(`Conflictos dañados en ${file}: se han apartado y se arranca sin conflictos.`);
      return new ConflictStore(file, []);
    }
    if (result.status === 'absent') return new ConflictStore(file, []);
    if (!Array.isArray(result.value)) {
      await quarantineFile(file);
      console.warn(`Conflictos con formato inesperado en ${file}: se han apartado y se arranca sin conflictos.`);
      return new ConflictStore(file, []);
    }
    if (!result.value.every(isContactConflict)) {
      await quarantineFile(file);
      console.warn(`Conflictos dañados en ${file}: se han apartado y se arranca sin conflictos.`);
      return new ConflictStore(file, []);
    }
    return new ConflictStore(file, result.value);
  }

  list(): ContactConflict[] {
    return structuredClone(this.items);
  }

  /** No repite un conflicto ya apartado (reintento tras un corte). */
  async add(conflict: ContactConflict): Promise<void> {
    const repeated = this.items.some((item) => item.bookId === conflict.bookId
      && item.remoteId === conflict.remoteId
      && sameFields(item.localFields, conflict.localFields));
    if (repeated) return;
    this.items.push(structuredClone(conflict));
    await this.persist();
  }

  async remove(id: string): Promise<boolean> {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    this.items.splice(index, 1);
    await this.persist();
    return true;
  }

  async removeBook(bookId: string): Promise<void> {
    const remaining = this.items.filter((item) => item.bookId !== bookId);
    if (remaining.length === this.items.length) return;
    this.items.splice(0, this.items.length, ...remaining);
    await this.persist();
  }

  private persist(): Promise<void> {
    return writeAtomic(this.file, JSON.stringify(this.items));
  }
}
