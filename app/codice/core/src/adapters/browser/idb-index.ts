// Índice local persistente en IndexedDB (IndexStore sobre el navegador).

import { t } from '../../i18n/index.ts';
import type { IndexCommit, IndexEntry, IndexSnapshot, IndexStore } from '../../types.ts';

const DB_VERSION = 1;
const ENTRIES_STORE = 'entries';
const META_STORE = 'meta';
const CURSOR_KEY = 'cursor';

function hasValidId(entry: IndexEntry): boolean {
  return typeof (entry as { id?: unknown }).id === 'string';
}

function writeFailed(detail: string): Error {
  return new Error(t('No se pudo guardar el índice local: {detail}. Vuelve a intentarlo.', { detail }));
}

function openFailed(detail: string): Error {
  return new Error(t('No se pudo abrir el índice local del vault: {detail}.', { detail }));
}

export class IdbIndexStore implements IndexStore {
  private readonly dbName: string;
  private readonly idb: IDBFactory;
  private db: Promise<IDBDatabase> | null = null;

  /** Base de datos `codice-index-<vaultName>`, versión 1, almacenes `entries` (keyPath 'id') y `meta` (clave 'cursor'). */
  constructor(vaultName: string, idb?: IDBFactory) {
    const factory = idb ?? globalThis.indexedDB;
    if (factory === undefined) {
      throw new Error(t('IndexedDB no está disponible en este entorno; no se puede usar el índice local.'));
    }
    this.idb = factory;
    this.dbName = `codice-index-${vaultName}`;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.db !== null) return this.db;
    this.db = new Promise((resolve, reject) => {
      const request = this.idb.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
          db.createObjectStore(ENTRIES_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        // No cachear una apertura fallida: el siguiente intento vuelve a abrir.
        this.db = null;
        reject(openFailed(request.error?.message ?? t('error desconocido')));
      };
    });
    return this.db;
  }

  async load(): Promise<IndexSnapshot> {
    const db = await this.openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([ENTRIES_STORE, META_STORE], 'readonly');
      const entriesRequest = tx.objectStore(ENTRIES_STORE).getAll();
      const cursorRequest = tx.objectStore(META_STORE).get(CURSOR_KEY);
      tx.oncomplete = () => {
        const entries = entriesRequest.result as IndexEntry[];
        resolve({
          cursor: typeof cursorRequest.result === 'number' ? cursorRequest.result : 0,
          entries,
        });
      };
      tx.onerror = () => reject(openFailed(tx.error?.message ?? t('error al leer')));
      tx.onabort = () => reject(openFailed(tx.error?.message ?? t('lectura cancelada')));
    });
  }

  async commit(batch: IndexCommit): Promise<void> {
    for (const entry of batch.put ?? []) {
      if (!hasValidId(entry)) {
        throw writeFailed(
          t('una entrada no válida no tiene «id» ({entry})', { entry: JSON.stringify(entry) }),
        );
      }
    }
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([ENTRIES_STORE, META_STORE], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(writeFailed(tx.error?.message ?? t('error desconocido')));
      tx.onabort = () => reject(writeFailed(tx.error?.message ?? t('transacción cancelada')));
      const entriesStore = tx.objectStore(ENTRIES_STORE);
      const metaStore = tx.objectStore(META_STORE);
      try {
        for (const entry of batch.put ?? []) entriesStore.put(entry);
        for (const id of batch.remove ?? []) entriesStore.delete(id);
        if (batch.cursor !== undefined) metaStore.put(batch.cursor, CURSOR_KEY);
      } catch (error) {
        tx.abort();
        reject(writeFailed(error instanceof Error ? error.message : t('entrada no válida')));
      }
    });
  }
}

/** Deja vacíos entradas y cursor del índice de un vault (al reenlazarlo a otro servidor/vault). */
export async function clearIndex(localId: string, idb?: IDBFactory): Promise<void> {
  const factory = idb ?? globalThis.indexedDB;
  if (factory === undefined) {
    throw new Error(t('IndexedDB no está disponible en este entorno; no se puede vaciar el índice local.'));
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(`codice-index-${localId}`, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ENTRIES_STORE)) {
        database.createObjectStore(ENTRIES_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(META_STORE)) database.createObjectStore(META_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(openFailed(request.error?.message ?? t('error desconocido')));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([ENTRIES_STORE, META_STORE], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(writeFailed(tx.error?.message ?? t('error desconocido')));
      tx.onabort = () => reject(writeFailed(tx.error?.message ?? t('transacción cancelada')));
      tx.objectStore(ENTRIES_STORE).clear();
      tx.objectStore(META_STORE).clear();
    });
  } finally {
    db.close();
  }
}
