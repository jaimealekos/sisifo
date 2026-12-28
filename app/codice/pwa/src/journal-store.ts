// Registro de sincronización de un vault en IndexedDB: base `codice-synclog`,
// almacén `log`, una clave por vault (`localId`).

import type { JournalStore, SyncLogEntry } from '@codice/core';
import { t } from './i18n/index.ts';

const DB_NAME = 'codice-synclog';
const DB_VERSION = 1;
const STORE = 'log';

const openDatabases = new WeakMap<IDBFactory, Promise<IDBDatabase>>();

function openError(detail: string): Error {
  return new Error(t('No se pudo abrir el registro de sincronización: {detail}.', { detail }));
}

function clearError(detail: string): Error {
  return new Error(t('No se pudo vaciar el registro de sincronización: {detail}.', { detail }));
}

function readError(detail: string): Error {
  return new Error(t('No se pudo leer el registro de sincronización: {detail}.', { detail }));
}

function saveError(detail: string): Error {
  return new Error(t('No se pudo guardar el registro de sincronización: {detail}.', { detail }));
}

function factory(idb?: IDBFactory): IDBFactory {
  const value = idb ?? globalThis.indexedDB;
  if (value === undefined) {
    throw new Error(t('IndexedDB no está disponible en este entorno; no se puede guardar el registro de sincronización.'));
  }
  return value;
}

function openDatabase(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(openError(request.error?.message ?? t('error desconocido')));
  });
}

function database(idb: IDBFactory): Promise<IDBDatabase> {
  let promise = openDatabases.get(idb);
  if (promise === undefined) {
    promise = openDatabase(idb);
    openDatabases.set(idb, promise);
  }
  return promise;
}

/** Borra el registro guardado de un vault (al reenlazarlo). */
export async function clearJournal(localId: string, idb?: IDBFactory): Promise<void> {
  const db = await database(factory(idb));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(clearError(tx.error?.message ?? t('error desconocido')));
    tx.onabort = () => reject(clearError(tx.error?.message ?? t('transacción cancelada')));
    tx.objectStore(STORE).delete(localId);
  });
}

export class IdbJournalStore implements JournalStore {
  private readonly localId: string;
  private readonly idb: IDBFactory;

  /** `localId`: vault cuyo registro se guarda; `idb` es una costura de prueba. */
  constructor(localId: string, idb?: IDBFactory) {
    this.idb = factory(idb);
    this.localId = localId;
  }

  /** Sin registro guardado devuelve []. */
  async load(): Promise<SyncLogEntry[]> {
    const db = await database(this.idb);
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(this.localId);
      tx.oncomplete = () => resolve(Array.isArray(request.result) ? (request.result as SyncLogEntry[]) : []);
      tx.onerror = () => reject(readError(tx.error?.message ?? t('error desconocido')));
      tx.onabort = () => reject(readError(tx.error?.message ?? t('transacción cancelada')));
    });
  }

  async save(entries: SyncLogEntry[]): Promise<void> {
    const db = await database(this.idb);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(saveError(tx.error?.message ?? t('error desconocido')));
      tx.onabort = () => reject(saveError(tx.error?.message ?? t('transacción cancelada')));
      tx.objectStore(STORE).put(entries, this.localId);
    });
  }
}
