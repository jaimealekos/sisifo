// Un vault abierto en el proceso principal de Electron: carpeta, motor de
// sincronización y vigilante. No importa `electron`: todo corre sobre Node.

import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  FileStat,
  FileSyncState,
  FileVersion,
  Journal,
  SyncEngine,
  SyncEvent,
  SyncLogEntry,
  SyncReport,
  SyncStatus,
  SyncTransport,
} from '@codice/core';
import { VaultUnavailableError, checkPath, createJournal, createSyncEngine, pathKey, scan } from '@codice/core';
import { NodeIndexStore, NodeVaultFs, watchVault } from '@codice/core/node';
import type { VaultEvent, VaultRef } from '../../../app/src/platform.ts';
import { JournalFileStore } from './journal-store.ts';
import { msg, t } from '../i18n/index.ts';

export interface VaultSessionDeps {
  /** `ref.folder` obligatorio. */
  ref: VaultRef;
  deviceName: string;
  /** null si el vault no está vinculado: sin motor, estado 'offline'. */
  transport: SyncTransport | null;
  /** Ficheros vivos del vault remoto; null = no emitir `download-progress`. */
  remoteFiles: number | null;
  /** Por defecto watchVault de @codice/core/node. */
  watch?: typeof import('@codice/core/node').watchVault;
  /** Oyente registrado antes de arrancar el motor: no se pierde el primer ciclo. */
  onEvent?: (event: VaultEvent) => void;
}

/** Ruta relativa del índice del motor dentro del vault. */
const INDEX_PATH = ['.codice', 'local', 'index.json'];
/** Ruta relativa del registro de sincronización dentro del vault. */
const JOURNAL_PATH = ['.codice', 'local', 'sync-log.json'];

/** Motivo de VaultUnavailableError cuando la carpeta no existe o no se deja leer. */
export const FOLDER_UNAVAILABLE = msg('la carpeta no existe o no se puede leer');

export class VaultSession {
  private readonly folder: string;
  private readonly fs: NodeVaultFs;
  private readonly index: NodeIndexStore;
  private readonly journal: Journal;
  private readonly transport: SyncTransport | null;
  private readonly engine: SyncEngine | null;
  private readonly stopWatching: (() => void) | null;
  private readonly stopEngineEvents: (() => void) | null;
  private readonly listeners = new Set<(event: VaultEvent) => void>();
  private pendingDownloadTotal: number | null;
  private downloadDone = 0;

  private constructor(
    deps: VaultSessionDeps,
    folder: string,
    fs: NodeVaultFs,
    index: NodeIndexStore,
    indexWasEmpty: boolean,
  ) {
    this.folder = folder;
    this.fs = fs;
    this.index = index;
    this.journal = createJournal(new JournalFileStore(join(folder, ...JOURNAL_PATH)));
    this.transport = deps.transport;
    // Registrado ya: el motor puede emitir en cuanto `open` llame a engine.start().
    if (deps.onEvent !== undefined) this.listeners.add(deps.onEvent);
    this.pendingDownloadTotal =
      indexWasEmpty && deps.transport !== null && deps.remoteFiles !== null ? deps.remoteFiles : null;

    if (deps.transport === null) {
      this.engine = null;
      this.stopEngineEvents = null;
    } else {
      const engine = createSyncEngine({
        fs,
        index,
        transport: deps.transport,
        config: { deviceName: deps.deviceName },
      });
      this.engine = engine;
      this.stopEngineEvents = engine.on((event) => this.handleEngineEvent(event));
    }

    const watch = deps.watch ?? watchVault;
    this.stopWatching = watch(folder, (path) => {
      this.engine?.notifyLocalChange(path);
      this.emit({ type: 'external-change', path });
    });
  }

  /** Abre un vault. Lanza VaultUnavailableError si la carpeta no existe. */
  static async open(deps: VaultSessionDeps): Promise<VaultSession> {
    const folder = deps.ref.folder;
    if (folder === null || folder === '') {
      throw new VaultUnavailableError(t('el vault no tiene carpeta en este dispositivo'));
    }
    const fs = new NodeVaultFs(folder);
    if (!(await fs.isAvailable())) {
      throw new VaultUnavailableError(t(FOLDER_UNAVAILABLE));
    }
    const index = new NodeIndexStore(join(folder, ...INDEX_PATH));
    const snapshot = await index.load();
    const session = new VaultSession(deps, folder, fs, index, snapshot.entries.length === 0);
    if (session.engine !== null) {
      try {
        await session.engine.start();
      } catch (error) {
        // No dejamos un vigilante ni temporizadores vivos si el motor no arranca.
        await session.close();
        throw error;
      }
    }
    return session;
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

  notifyLocalChange(path?: string): void {
    this.engine?.notifyLocalChange(path);
  }

  get syncStatus(): SyncStatus {
    return this.engine?.status ?? 'offline';
  }

  /** true si el vault está vinculado a un servidor y tiene motor de sincronización. */
  get linked(): boolean {
    return this.engine !== null;
  }

  /** Escaneo de la carpeta frente al índice: número de cambios locales. */
  async pendingCount(): Promise<number> {
    const snapshot = await this.index.load();
    const result = await scan(this.fs, snapshot.entries);
    return result.changes.length;
  }

  async syncNow(): Promise<SyncReport> {
    if (this.engine === null) {
      throw new Error(
        t('Este vault no está vinculado a un servidor. Vincula el vault en Ajustes → Sincronización para poder sincronizar.'),
      );
    }
    return this.engine.syncNow();
  }

  confirmDeletes(): void {
    this.engine?.confirmDeletes();
  }

  /** Versiones de un fichero sincronizado, la más reciente primero. */
  async listVersions(path: string): Promise<FileVersion[]> {
    if (this.transport === null) return [];
    const snapshot = await this.index.load();
    const key = pathKey(path);
    const entry = snapshot.entries.find((candidate) => candidate.version > 0 && pathKey(candidate.path) === key);
    if (entry === undefined) return [];
    return this.transport.listVersions(entry.id);
  }

  /** Contenido de una versión por su hash. Lanza si el vault no está vinculado. */
  async readVersion(hash: string): Promise<Uint8Array> {
    if (this.transport === null) {
      throw new Error(
        t('Este vault no está vinculado a un servidor: no se pueden leer versiones. Vincula el vault en Ajustes → Sincronización.'),
      );
    }
    return this.transport.getBlob(hash);
  }

  /** Registro de sincronización de este dispositivo, el más antiguo primero. */
  async syncLog(): Promise<SyncLogEntry[]> {
    await this.journal.ready;
    return this.journal.entries();
  }

  /** Estado de sincronización por fichero; [] si el vault no está vinculado. */
  async syncFiles(): Promise<FileSyncState[]> {
    return this.engine === null ? [] : this.engine.fileStates();
  }

  /** Ruta absoluta validada para servir `codice-vault://`; null si sale de la carpeta o no existe. */
  resolveResource(path: string): string | null {
    if (checkPath(path) !== null) return null;
    const root = resolve(this.folder);
    const target = resolve(root, ...path.split('/'));
    const rel = relative(root, target);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    try {
      if (!statSync(target).isFile()) return null;
      // El chequeo léxico no sigue enlaces: un enlace dentro del vault podría apuntar fuera.
      const realRoot = realpathSync(root);
      const realTarget = realpathSync(target);
      const realRel = relative(realRoot, realTarget);
      if (realRel === '..' || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) return null;
      return target;
    } catch {
      return null;
    }
  }

  on(listener: (event: VaultEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    this.stopWatching?.();
    this.stopEngineEvents?.();
    // engine.stop() cancela los temporizadores sin forzar la subida pendiente:
    // los ficheros ya están en disco y el siguiente arranque los empuja.
    try {
      if (this.engine !== null) await this.engine.stop();
    } finally {
      // El registro se vuelca aunque el motor falle al parar.
      await this.journal.flush();
    }
    this.listeners.clear();
  }

  /** Reenvía el evento del motor y sintetiza el progreso de la primera descarga. */
  private handleEngineEvent(event: SyncEvent): void {
    if (event.type === 'log') this.journal.append(event.entry);
    if (event.type === 'file-changed' && this.pendingDownloadTotal !== null) {
      this.downloadDone += 1;
      this.emit({ type: 'download-progress', done: this.downloadDone, total: this.pendingDownloadTotal });
    }
    this.emit(event);
    if (event.type === 'status' && event.status === 'idle' && this.pendingDownloadTotal !== null) {
      const total = this.pendingDownloadTotal;
      this.pendingDownloadTotal = null;
      this.emit({ type: 'download-progress', done: total, total });
    }
  }

  private emit(event: VaultEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        console.error('Un oyente del vault falló:', error);
      }
    }
  }
}
