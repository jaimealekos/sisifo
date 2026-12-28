// VaultHost de la PWA: OPFS + IndexedDB con el motor de sincronización en la página.
//

import {
  createJournal,
  createSyncEngine,
  HttpTransport,
  listVaults,
  scan,
  type FileSyncState,
  type SyncEngine,
  type SyncLogEntry,
  type SyncReport,
  type SyncStatus,
  type SyncTransport,
} from '@codice/core';
import { IdbIndexStore, OpfsVaultFs, type DirHandle } from '@codice/core/browser';
import type { DeviceSettings, VaultEvent, VaultHost, VaultRef } from '@codice/app/platform';
import { IdbJournalStore } from './journal-store.ts';
import { t } from './i18n/index.ts';

export interface PwaVaultDeps {
  /** Raíz de OPFS; por defecto `navigator.storage.getDirectory()`. */
  root?: DirHandle;
  /** Factoría de IndexedDB; por defecto `globalThis.indexedDB`. */
  idb?: IDBFactory;
  /** Transporte inyectable para pruebas; por defecto un `HttpTransport` al servidor. */
  transport?: SyncTransport;
  /** Ficheros vivos del vault remoto; si se indica, es el `total` sin consultar al servidor (pruebas). */
  remoteFiles?: number;
}

/** Abre un vault de la PWA: monta el sistema de ficheros, el índice y el motor. */
export async function openPwaVault(ref: VaultRef, settings: DeviceSettings, deps: PwaVaultDeps = {}): Promise<VaultHost> {
  const root = deps.root ?? (await opfsRoot());
  const vaultDir = await openVaultDir(root, ref.localId);
  const fs = new OpfsVaultFs(vaultDir);
  const index = new IdbIndexStore(ref.localId, deps.idb);
  const transport = deps.transport ?? createTransport(ref, settings);
  return createHost(ref, settings, fs, index, transport, deps);
}

/** Raíz de OPFS del navegador; lanza si el almacenamiento no está disponible. */
async function opfsRoot(): Promise<DirHandle> {
  const storage = (globalThis as { navigator?: { storage?: StorageManager } }).navigator?.storage;
  if (storage === undefined || typeof storage.getDirectory !== 'function') {
    throw new Error(
      t('El almacenamiento del navegador no está disponible: este navegador no ofrece OPFS (navigator.storage.getDirectory). No se puede abrir el vault.'),
    );
  }
  return (await storage.getDirectory()) as unknown as DirHandle;
}

/** Abre (creándola) `vaults/<localId>/` bajo la raíz de OPFS. */
async function openVaultDir(root: DirHandle, localId: string): Promise<DirHandle> {
  const vaults = await root.getDirectoryHandle('vaults', { create: true });
  return vaults.getDirectoryHandle(localId, { create: true });
}

/** Transporte al servidor configurado; null si el vault no está vinculado. */
function createTransport(ref: VaultRef, settings: DeviceSettings): SyncTransport | null {
  if (ref.remoteVaultId === null) return null;
  return new HttpTransport({
    baseUrl: `${settings.serverUrl}/api/v1`,
    vault: ref.remoteVaultId,
    device: settings.deviceName,
  });
}

/** Ficheros vivos del vault remoto, para el progreso de la descarga inicial; null si no se sabe. */
async function remoteFileCount(ref: VaultRef, settings: DeviceSettings, deps: PwaVaultDeps): Promise<number | null> {
  if (deps.remoteFiles !== undefined) return deps.remoteFiles;
  // Con un transporte inyectado (pruebas) no se consulta al servidor: nada de red.
  if (deps.transport !== undefined) return null;
  if (ref.remoteVaultId === null) return null;
  try {
    const vaults = await listVaults({ baseUrl: `${settings.serverUrl}/api/v1`, device: settings.deviceName });
    return vaults.find((vault) => vault.name === ref.remoteVaultId)?.files ?? null;
  } catch (error) {
    // Sin conexión no hay progreso que mostrar; el motor reintentará solo.
    console.warn('No se pudo contar los ficheros remotos para el progreso de la descarga:', error);
    return null;
  }
}

async function createHost(
  ref: VaultRef,
  settings: DeviceSettings,
  fs: OpfsVaultFs,
  index: IdbIndexStore,
  transport: SyncTransport | null,
  deps: PwaVaultDeps,
): Promise<VaultHost> {
  const listeners = new Set<(event: VaultEvent) => void>();
  const emit = (event: VaultEvent): void => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        // Una excepción en un oyente no rompe el host ni a los demás oyentes.
        console.error('Un oyente del vault lanzó un error al recibir un evento; el host sigue funcionando:', error);
      }
    }
  };

  const journal = createJournal(new IdbJournalStore(ref.localId, deps.idb));

  const engine: SyncEngine | null =
    transport === null ? null : createSyncEngine({ fs, index, transport, config: { deviceName: settings.deviceName } });

  let downloadTotal: number | null = null;
  let downloadDone = 0;
  let downloading = false;

  if (engine !== null) {
    engine.on((event) => {
      if (event.type === 'log') journal.append(event.entry);
      emit(event);
      if (!downloading || downloadTotal === null) return;
      if (event.type === 'file-changed') {
        downloadDone += 1;
        emit({ type: 'download-progress', done: downloadDone, total: downloadTotal });
      } else if (event.type === 'status' && event.status === 'idle') {
        downloading = false;
        emit({ type: 'download-progress', done: downloadTotal, total: downloadTotal });
      }
    });
    const detectDownload = deps.remoteFiles !== undefined || deps.transport === undefined;
    if (detectDownload) {
      const snapshot = await index.load();
      if (snapshot.entries.length === 0) {
        downloadTotal = await remoteFileCount(ref, settings, deps);
        downloadDone = 0;
        downloading = downloadTotal !== null && downloadTotal > 0;
      }
    }
    await engine.start();
  }

  const pendingCount = async (): Promise<number> => {
    if (engine === null) return 0;
    const snapshot = await index.load();
    return (await scan(fs, snapshot.entries)).changes.length;
  };

  return {
    ref,
    list: () => fs.list(),
    stat: (path) => fs.stat(path),
    read: (path) => fs.read(path),
    write: (path, data) => fs.write(path, data),
    move: (from, to) => fs.move(from, to),
    trash: (path) => fs.trash(path),
    resourceUrl: (path) => `/vault-file/${ref.localId}/${encodeURIComponent(path)}`,
    notifyLocalChange: (path) => {
      engine?.notifyLocalChange(path);
    },
    get syncStatus(): SyncStatus {
      return engine?.status ?? 'offline';
    },
    pendingCount,
    syncNow: (): Promise<SyncReport> => {
      if (engine === null) {
        return Promise.reject(
          new Error(t('Este vault no está vinculado a un servidor; no se puede sincronizar.')),
        );
      }
      return engine.syncNow();
    },
    confirmDeletes: () => {
      engine?.confirmDeletes();
    },
    listVersions: async (path) => {
      if (transport === null) return [];
      const snapshot = await index.load();
      const entry = snapshot.entries.find((item) => item.path === path);
      if (entry === undefined || entry.version === 0) return [];
      return transport.listVersions(entry.id);
    },
    readVersion: (hash) => {
      if (transport === null) {
        return Promise.reject(
          new Error(t('Este vault no está vinculado a un servidor; no hay versiones que leer.')),
        );
      }
      return transport.getBlob(hash);
    },
    syncLog: async (): Promise<SyncLogEntry[]> => journal.entries(),
    syncFiles: async (): Promise<FileSyncState[]> => (engine === null ? [] : engine.fileStates()),
    on: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close: async () => {
      if (engine !== null) await engine.stop();
      await journal.flush();
    },
  };
}
