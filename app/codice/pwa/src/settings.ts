// Ajustes del dispositivo de la PWA: un único registro en IndexedDB `codice-settings`.
//

import type { DeviceSettings, VaultRef } from '@codice/app/platform';
import { t } from './i18n/index.ts';

const DB_NAME = 'codice-settings';
const DB_VERSION = 1;
const STORE = 'settings';
const RECORD_KEY = 'device';

/** Rango y paso del zoom de la interfaz (Ajustes → Apariencia). */
const ZOOM_MIN = 80;
const ZOOM_MAX = 200;
const ZOOM_STEP = 10;
const DEFAULT_ZOOM = 100;

const openDatabases = new WeakMap<IDBFactory, Promise<IDBDatabase>>();

function openError(detail: string): Error {
  return new Error(t('No se pudieron abrir los ajustes del dispositivo: {detail}.', { detail }));
}

function readError(detail: string): Error {
  return new Error(t('No se pudieron leer los ajustes del dispositivo: {detail}.', { detail }));
}

function saveError(detail: string): Error {
  return new Error(t('No se pudieron guardar los ajustes del dispositivo: {detail}.', { detail }));
}

function factory(idb?: IDBFactory): IDBFactory {
  const value = idb ?? globalThis.indexedDB;
  if (value === undefined) {
    throw new Error(t('IndexedDB no está disponible en este entorno; no se pueden guardar los ajustes del dispositivo.'));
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

function locationOrigin(): string {
  return (globalThis as { location?: { origin?: string } }).location?.origin ?? '';
}

/** En iPhone y iPad el nombre por defecto es el del dispositivo; en el resto, «iPhone». */
function defaultDeviceName(): string {
  const navigatorLike = (globalThis as { navigator?: { userAgent?: string; maxTouchPoints?: number } }).navigator;
  const userAgent = navigatorLike?.userAgent ?? '';
  const isIPad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && (navigatorLike?.maxTouchPoints ?? 0) > 1);
  return isIPad ? 'iPad' : 'iPhone';
}

function defaultSettings(): DeviceSettings {
  return {
    deviceName: defaultDeviceName(),
    serverUrl: locationOrigin(),
    colorMode: 'dark',
    defaultView: 'edit',
    zoom: DEFAULT_ZOOM,
    readableLineLength: true,
    spellcheck: true,
    recentVaults: [],
    reopenLastVault: true,
  };
}

/** Acota el zoom a 80–200 y lo redondea a múltiplos de 10. */
function normalizeZoom(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_ZOOM;
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
  return Math.round(clamped / ZOOM_STEP) * ZOOM_STEP;
}

/** Completa con los valores por defecto cualquier campo ausente o inválido del registro guardado. */
function normalize(value: unknown): DeviceSettings {
  const base = defaultSettings();
  if (value === null || typeof value !== 'object') return base;
  const record = value as Partial<DeviceSettings>;
  return {
    deviceName: typeof record.deviceName === 'string' && record.deviceName !== '' ? record.deviceName : base.deviceName,
    serverUrl: typeof record.serverUrl === 'string' ? record.serverUrl : base.serverUrl,
    colorMode: record.colorMode === 'dark' || record.colorMode === 'light' || record.colorMode === 'system' ? record.colorMode : base.colorMode,
    defaultView: record.defaultView === 'edit' || record.defaultView === 'read' ? record.defaultView : base.defaultView,
    zoom: normalizeZoom(record.zoom),
    readableLineLength: typeof record.readableLineLength === 'boolean' ? record.readableLineLength : base.readableLineLength,
    spellcheck: typeof record.spellcheck === 'boolean' ? record.spellcheck : base.spellcheck,
    reopenLastVault: typeof record.reopenLastVault === 'boolean' ? record.reopenLastVault : base.reopenLastVault,
    recentVaults: Array.isArray(record.recentVaults) ? (record.recentVaults as VaultRef[]) : base.recentVaults,
  };
}

/** Lee los ajustes; sin registro guardado devuelve los valores por defecto. */
export async function loadSettings(idb?: IDBFactory): Promise<DeviceSettings> {
  const db = await database(factory(idb));
  const stored = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(RECORD_KEY);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(readError(tx.error?.message ?? t('error desconocido')));
    tx.onabort = () => reject(readError(tx.error?.message ?? t('transacción cancelada')));
  });
  return normalize(stored);
}

/** Guarda los ajustes en el único registro de la base. */
export async function saveSettings(settings: DeviceSettings, idb?: IDBFactory): Promise<void> {
  const db = await database(factory(idb));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(saveError(tx.error?.message ?? t('error desconocido')));
    tx.onabort = () => reject(saveError(tx.error?.message ?? t('transacción cancelada')));
    tx.objectStore(STORE).put(settings, RECORD_KEY);
  });
}

// Resultado de `navigator.storage.persist()`; Ajustes → Sincronización lo mostrará en la integración.
let storagePersistedValue: boolean | null = null;

/** Anota el resultado de pedir almacenamiento persistente al arrancar. */
export function setStoragePersisted(value: boolean): void {
  storagePersistedValue = value;
}

/** Último resultado conocido de `navigator.storage.persist()`; null si aún no se comprobó. */
export function storagePersisted(): boolean | null {
  return storagePersistedValue;
}
