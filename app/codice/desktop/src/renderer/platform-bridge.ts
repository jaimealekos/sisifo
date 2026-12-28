// Implementación del renderer: `Platform` y `VaultHost` sobre `window.codiceBridge`.
// Reconstruye los errores que llegan serializados desde el proceso principal.

import type {
  FileStat,
  FileSyncState,
  FileVersion,
  SyncLogEntry,
  SyncReport,
  SyncStatus,
} from '@codice/core';
import type {
  DeviceSettings,
  NotionImportSummary,
  PickedFile,
  Platform,
  RemoteVaultInfo,
  ServerCheck,
  VaultEvent,
  VaultHost,
  VaultRef,
} from '../../../app/src/platform.ts';
import { isErrorResult, reviveError } from '../ipc-errors.ts';
import type { SerializedVaultEvent, VaultEventEnvelope, VaultListEntries } from '../ipc.ts';

declare const __APP_VERSION__: string;

interface CodiceBridge {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (payload: unknown) => unknown): () => void;
}

declare global {
  interface Window {
    codiceBridge: CodiceBridge;
  }
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = await window.codiceBridge.invoke(channel, ...args);
  if (isErrorResult(result)) throw reviveError(result.__error);
  return result as T;
}

function reviveVaultEvent(event: SerializedVaultEvent): VaultEvent {
  return event.type === 'error' ? { type: 'error', error: reviveError(event.error) } : event;
}

/** Convierte las entradas planas que cruzan el IPC en el `Map` que espera `VaultHost`. */
export function entriesToMap(entries: VaultListEntries): Map<string, FileStat> {
  return new Map(entries);
}

const hosts = new Map<string, BridgeVaultHost>();
let subscribed = false;

/** Una sola suscripción a `vault:event` reparte los sobres entre las sesiones abiertas. */
function ensureEventSubscription(): void {
  if (subscribed) return;
  subscribed = true;
  window.codiceBridge.on('vault:event', (payload) => {
    const envelope = payload as VaultEventEnvelope;
    hosts.get(envelope.localId)?.deliver(envelope.event);
  });
}

class BridgeVaultHost implements VaultHost {
  readonly ref: VaultRef;
  private readonly listeners = new Set<(event: VaultEvent) => void>();
  private status: SyncStatus = 'offline';

  constructor(ref: VaultRef) {
    this.ref = ref;
    hosts.set(this.ref.localId, this);
    ensureEventSubscription();
  }

  /** Actualiza el estado cacheado desde el proceso principal. */
  async refreshStatus(): Promise<void> {
    this.status = await invoke<SyncStatus>('vault:status', this.ref.localId);
  }

  async list(): Promise<Map<string, FileStat>> {
    return entriesToMap(await invoke<VaultListEntries>('vault:list', this.ref.localId));
  }

  stat(path: string): Promise<FileStat | null> {
    return invoke<FileStat | null>('vault:stat', this.ref.localId, path);
  }

  read(path: string): Promise<Uint8Array> {
    return invoke<Uint8Array>('vault:read', this.ref.localId, path);
  }

  write(path: string, data: Uint8Array): Promise<FileStat> {
    return invoke<FileStat>('vault:write', this.ref.localId, path, data);
  }

  move(from: string, to: string): Promise<FileStat> {
    return invoke<FileStat>('vault:move', this.ref.localId, from, to);
  }

  trash(path: string): Promise<void> {
    return invoke<void>('vault:trash', this.ref.localId, path);
  }

  resourceUrl(path: string): string {
    return `codice-vault://${encodeURIComponent(this.ref.localId)}/${encodeURI(path)}`;
  }

  notifyLocalChange(path?: string): void {
    void invoke<void>('vault:notify', this.ref.localId, path).catch((error: unknown) => {
      console.error('No se pudo avisar del cambio local:', error);
    });
  }

  get syncStatus(): SyncStatus {
    return this.status;
  }

  pendingCount(): Promise<number> {
    return invoke<number>('vault:pending', this.ref.localId);
  }

  syncNow(): Promise<SyncReport> {
    return invoke<SyncReport>('vault:sync-now', this.ref.localId);
  }

  confirmDeletes(): void {
    void invoke<void>('vault:confirm-deletes', this.ref.localId).catch((error: unknown) => {
      console.error('No se pudieron confirmar los borrados:', error);
    });
  }

  listVersions(path: string): Promise<FileVersion[]> {
    return invoke<FileVersion[]>('vault:versions', this.ref.localId, path);
  }

  readVersion(hash: string): Promise<Uint8Array> {
    return invoke<Uint8Array>('vault:read-version', this.ref.localId, hash);
  }

  syncLog(): Promise<SyncLogEntry[]> {
    return invoke<SyncLogEntry[]>('vault:sync-log', this.ref.localId);
  }

  syncFiles(): Promise<FileSyncState[]> {
    return invoke<FileSyncState[]>('vault:sync-files', this.ref.localId);
  }

  on(listener: (event: VaultEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    hosts.delete(this.ref.localId);
    this.listeners.clear();
    await invoke<void>('vault:close', this.ref.localId);
  }

  /** Entrega un evento ya reconstruido a los oyentes de esta sesión. */
  deliver(serialized: SerializedVaultEvent): void {
    const event = reviveVaultEvent(serialized);
    if (event.type === 'status') this.status = event.status;
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error('Un oyente del vault falló:', error);
      }
    }
  }
}

/** Crea el `Platform` de escritorio sobre el puente del preload. */
export function createPlatform(): Platform {
  return {
    kind: 'desktop',
    appVersion: __APP_VERSION__,
    loadSettings(): Promise<DeviceSettings> {
      return invoke<DeviceSettings>('settings:load');
    },
    saveSettings(settings: DeviceSettings): Promise<void> {
      return invoke<void>('settings:save', settings);
    },
    async openVault(ref: VaultRef): Promise<VaultHost> {
      // El host se registra antes de invocar: si no, se perderían los eventos iniciales del motor.
      const host = new BridgeVaultHost(ref);
      try {
        await invoke<void>('vault:open', ref);
        await host.refreshStatus();
      } catch (error) {
        hosts.delete(ref.localId);
        // La apertura quedó a medias: cerramos la sesión del main antes de propagar.
        try {
          await host.close();
        } catch (closeError) {
          console.error('No se pudo cerrar el vault tras fallar la apertura:', closeError);
        }
        throw error;
      }
      return host;
    },
    pickFolder(): Promise<VaultRef | null> {
      return invoke<VaultRef | null>('dialog:pick-folder');
    },
    createVault(parentFolder: string, name: string): Promise<VaultRef> {
      return invoke<VaultRef>('vault:create', parentFolder, name);
    },
    checkServer(url: string): Promise<ServerCheck> {
      return invoke<ServerCheck>('server:check', url);
    },
    listRemoteVaults(): Promise<RemoteVaultInfo[]> {
      return invoke<RemoteVaultInfo[]>('remote:list');
    },
    createRemoteVault(name: string): Promise<RemoteVaultInfo> {
      return invoke<RemoteVaultInfo>('remote:create', name);
    },
    deleteRemoteVault(name: string): Promise<void> {
      return invoke<void>('remote:delete', name);
    },
    linkVault(ref: VaultRef | null, remote: RemoteVaultInfo): Promise<VaultRef> {
      return invoke<VaultRef>('vault:link', ref, remote);
    },
    forgetVault(localId: string): Promise<void> {
      return invoke<void>('vault:forget', localId);
    },
    pickFile(extensions: string[]): Promise<PickedFile | null> {
      return invoke<PickedFile | null>('dialog:pick-file', extensions);
    },
    revealInSystem(vault: VaultHost, path: string): Promise<void> {
      return invoke<void>('shell:reveal', vault.ref.localId, path);
    },
    async exportPdf(suggestedName: string, prepare: () => Promise<void>): Promise<string | null> {
      if (!(await invoke<boolean>('note:export-pdf-path', suggestedName))) return null;
      await prepare();
      return invoke<string>('note:export-pdf');
    },
    revealExportedPdf(): Promise<void> {
      return invoke<void>('note:reveal-pdf');
    },
    async importNotion(vault: VaultHost, onProgress): Promise<NotionImportSummary | null> {
      const unsubscribe = window.codiceBridge.on('vault:import-progress', (payload) => {
        const { done, total } = payload as { done: number; total: number };
        onProgress(done, total);
      });
      try {
        return await invoke<NotionImportSummary | null>('vault:import-notion', vault.ref.localId);
      } finally {
        unsubscribe();
      }
    },
    cancelNotionImport(): Promise<void> {
      return invoke<void>('vault:import-cancel');
    },
    openExternal(url: string): Promise<void> {
      return invoke<void>('shell:open-external', url);
    },
    window: {
      minimize(): void {
        void invoke<void>('window:minimize').catch((error: unknown) => {
          console.error('No se pudo minimizar la ventana:', error);
        });
      },
      toggleMaximize(): void {
        void invoke<void>('window:toggle-maximize').catch((error: unknown) => {
          console.error('No se pudo maximizar la ventana:', error);
        });
      },
      close(): void {
        void invoke<void>('window:close').catch((error: unknown) => {
          console.error('No se pudo cerrar la ventana:', error);
        });
      },
      onMaximizedChange(listener: (maximized: boolean) => void): () => void {
        void invoke<boolean>('window:maximized')
          .then(listener)
          .catch((error: unknown) => {
            console.error('No se pudo consultar el estado de la ventana:', error);
          });
        return window.codiceBridge.on('window:maximized', (payload) => listener(Boolean(payload)));
      },
    },
    onBeforeQuit(listener: () => Promise<void>): () => void {
      return window.codiceBridge.on('app:before-quit', () => listener());
    },
    onOpenNote(listener: (path: string) => void): () => void {
      return window.codiceBridge.on('app:open-note', (payload) => {
        if (typeof payload === 'string') listener(payload);
      });
    },
  };
}
