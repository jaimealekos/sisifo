// VaultHost en memoria para las pruebas de la interfaz. Se apoya en MemoryVaultFs de core.
// Lo crea ui-vault y lo reutilizan ui-documents, ui-shell y otros.

import type { FileStat, FileSyncState, FileVersion, SyncLogEntry, SyncReport, SyncStatus } from '@codice/core';
import { MemoryVaultFs } from '../../../core/test/support/memory-fs.ts';
import type { VaultEvent, VaultHost, VaultRef } from '../../src/platform.ts';

const NO_CONNECTION = 'No hay conexión con el servidor: no se puede leer la versión.';

export class MemoryHost implements VaultHost {
  readonly ref: VaultRef;
  readonly fs: MemoryVaultFs;
  /** Rutas avisadas con notifyLocalChange, en orden. */
  readonly notifications: (string | undefined)[] = [];
  /** Versiones por ruta y blobs por hash, para las pruebas de historial. */
  readonly versions = new Map<string, FileVersion[]>();
  readonly blobs = new Map<string, Uint8Array>();
  /** Registro de sincronización, el más antiguo primero (para la vista de sincronización). */
  syncLogEntries: SyncLogEntry[] = [];
  /** Estado por fichero que devuelve syncFiles(). */
  syncFileStates: FileSyncState[] = [];
  /** Llamadas recibidas, para comprobar que no se consulta de más. */
  syncFilesCalls = 0;
  syncLogCalls = 0;

  syncStatus: SyncStatus = 'offline';

  private readonly listeners = new Set<(event: VaultEvent) => void>();
  private pending = 0;

  constructor(files: Record<string, string | Uint8Array> = {}, ref?: Partial<VaultRef>, clock?: () => number) {
    this.fs = new MemoryVaultFs(files, clock);
    this.ref = { localId: 'local', name: 'Prueba', folder: null, remoteVaultId: null, ...ref };
  }

  list(): Promise<Map<string, FileStat>> {
    return this.fs.list();
  }

  stat(path: string): Promise<FileStat | null> {
    return this.fs.stat(path);
  }

  read(path: string): Promise<Uint8Array> {
    return this.fs.read(path);
  }

  write(path: string, data: Uint8Array): Promise<FileStat> {
    return this.fs.write(path, data);
  }

  move(from: string, to: string): Promise<FileStat> {
    return this.fs.move(from, to);
  }

  trash(path: string): Promise<void> {
    return this.fs.trash(path);
  }

  resourceUrl(path: string): string {
    return `codice-vault://${this.ref.localId}/${encodeURIComponent(path)}`;
  }

  notifyLocalChange(path?: string): void {
    this.notifications.push(path);
    this.pending += 1;
  }

  pendingCount(): Promise<number> {
    return Promise.resolve(this.pending);
  }

  syncNow(): Promise<SyncReport> {
    return Promise.resolve({ pulled: 0, pushed: 0, conflicts: 0, deletesBlocked: 0 });
  }

  confirmDeletes(): void {}

  listVersions(path: string): Promise<FileVersion[]> {
    return Promise.resolve(this.versions.get(path) ?? []);
  }

  readVersion(hash: string): Promise<Uint8Array> {
    const blob = this.blobs.get(hash);
    if (blob === undefined) return Promise.reject(new Error(NO_CONNECTION));
    return Promise.resolve(blob.slice());
  }

  syncLog(): Promise<SyncLogEntry[]> {
    this.syncLogCalls += 1;
    return Promise.resolve([...this.syncLogEntries]);
  }

  syncFiles(): Promise<FileSyncState[]> {
    this.syncFilesCalls += 1;
    return Promise.resolve([...this.syncFileStates]);
  }

  on(listener: (event: VaultEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): Promise<void> {
    this.listeners.clear();
    return Promise.resolve();
  }

  /** Emite un evento a los oyentes; para simular cambios externos en las pruebas. */
  emit(event: VaultEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

/** MemoryHost que falla en la n-ésima llamada a move o trash (1-based); para pruebas de fallo parcial. */
export class FlakyHost extends MemoryHost {
  failMoveAt: number | null = null;
  failTrashAt: number | null = null;
  moveError = 'fallo de disco';
  trashError = 'fallo de disco';

  private moves = 0;
  private trashes = 0;

  async move(from: string, to: string): Promise<FileStat> {
    this.moves += 1;
    if (this.failMoveAt !== null && this.moves === this.failMoveAt) throw new Error(this.moveError);
    return super.move(from, to);
  }

  async trash(path: string): Promise<void> {
    this.trashes += 1;
    if (this.failTrashAt !== null && this.trashes === this.failTrashAt) throw new Error(this.trashError);
    return super.trash(path);
  }
}
