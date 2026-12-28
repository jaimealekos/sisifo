// Servidor falso en memoria que implementa SyncTransport con las reglas de docs/protocolo.md.
// Varios clientes pueden compartir la misma instancia (mismo vault simulado).

import type {
  ChangesPage,
  DeleteFileRequest,
  FileId,
  FileVersion,
  PutFileRequest,
  RemoteFile,
  SyncTransport,
  WriteResult,
} from '../../src/types.ts';
import { createHash } from 'node:crypto';
import { NetworkError, ServerError } from '../../src/errors.ts';
import { checkPath, pathKey } from '../../src/paths/paths.ts';

const DEFAULT_LIMIT = 500;

export interface MemoryServerOptions {
  /** Nombre de dispositivo que queda en los ficheros. Por defecto 'memory'. */
  device?: string;
  /** Reloj del servidor para `created_at`. Por defecto Date.now. */
  now?: () => number;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** Servidor de sincronización en memoria: versiones, lápidas, blobs e idempotencia por opId. */
export class MemoryServer implements SyncTransport {
  private readonly files = new Map<FileId, RemoteFile>();
  private readonly history = new Map<FileId, FileVersion[]>();
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly opResults = new Map<string, WriteResult>();
  private readonly headListeners: ((seq: number) => void)[] = [];
  private readonly connectionListeners: ((connected: boolean) => void)[] = [];
  private readonly device: string;
  private readonly now: () => number;
  private seq = 0;

  /** Si es true, el siguiente putFile aceptado se aplica pero lanza NetworkError (respuesta perdida). */
  loseNextResponse = false;

  constructor(options: MemoryServerOptions = {}) {
    this.device = options.device ?? 'memory';
    this.now = options.now ?? Date.now;
  }

  /** Seq actual del vault. */
  get head(): number {
    return this.seq;
  }

  /** Ficheros vivos (no borrados), por ruta. */
  livePaths(): string[] {
    return [...this.files.values()].filter((file) => !file.deleted).map((file) => file.path).sort();
  }

  /** Todas las rutas, incluidas las lápidas. */
  allPaths(): string[] {
    return [...this.files.values()].map((file) => file.path).sort();
  }

  fileById(id: FileId): RemoteFile | undefined {
    const file = this.files.get(id);
    return file === undefined ? undefined : clone(file);
  }

  fileByPath(path: string): RemoteFile | undefined {
    const key = pathKey(path);
    for (const file of this.files.values()) {
      if (!file.deleted && pathKey(file.path) === key) return clone(file);
    }
    return undefined;
  }

  /** Crea un fichero directamente en el servidor (para preparar escenarios de pull). */
  seed(path: string, data: Uint8Array | string, device = this.device): RemoteFile {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data.slice();
    const hash = hashOf(bytes);
    this.blobs.set(hash, bytes);
    const id = `seed-${this.files.size + 1}`;
    const file: RemoteFile = {
      id,
      path,
      version: 1,
      hash,
      size: bytes.length,
      deleted: false,
      mtime: this.now(),
      device,
      seq: ++this.seq,
    };
    this.files.set(id, file);
    this.history.set(id, [{ ...file, createdAt: this.now() }]);
    return clone(file);
  }

  /** Dispara el aviso de WebSocket a los suscriptores. */
  emitHead(seq = this.seq): void {
    for (const listener of this.headListeners) listener(seq);
  }

  /** Dispara el cambio de conexión a los suscriptores. */
  setConnected(connected: boolean): void {
    for (const listener of this.connectionListeners) listener(connected);
  }

  async getChanges(since: number, limit = DEFAULT_LIMIT): Promise<ChangesPage> {
    const pending = [...this.files.values()].filter((file) => file.seq > since).sort((a, b) => a.seq - b.seq);
    const page = pending.slice(0, limit);
    const last = page[page.length - 1];
    return {
      changes: page.map((file) => clone(file)),
      seq: last === undefined ? since : last.seq,
      more: pending.length > limit,
      head: this.seq,
    };
  }

  async getFile(id: FileId): Promise<RemoteFile> {
    const file = this.files.get(id);
    if (file === undefined) throw new ServerError(404, 'file_not_found', `no existe el fichero ${id}`);
    return clone(file);
  }

  async putFile(id: FileId, req: PutFileRequest): Promise<WriteResult> {
    const stored = this.opResults.get(req.opId);
    if (stored !== undefined) return clone(stored);

    const failure = checkPath(req.path);
    if (failure !== null) throw new ServerError(422, 'invalid_path', failure.detail);
    if (!this.blobs.has(req.hash)) throw new ServerError(412, 'blob_missing', `falta el blob ${req.hash}`);

    const existing = this.files.get(id);
    if (existing === undefined) {
      if (req.baseVersion !== 0) throw new ServerError(404, 'file_not_found', `no existe el fichero ${id}`);
    } else if (existing.version !== req.baseVersion) {
      return { ok: false, reason: 'version_conflict', current: clone(existing) };
    }

    const occupant = this.liveOccupant(req.path, id);
    if (occupant !== undefined) return { ok: false, reason: 'path_conflict', current: clone(occupant) };

    if (existing !== undefined && !existing.deleted && existing.path === req.path && existing.hash === req.hash) {
      return { ok: true, file: clone(existing) };
    }

    const file: RemoteFile = {
      id,
      path: req.path,
      version: existing === undefined ? 1 : existing.version + 1,
      hash: req.hash,
      size: req.size,
      deleted: false,
      mtime: req.mtime,
      device: this.device,
      seq: ++this.seq,
    };
    this.files.set(id, file);
    const versions = this.history.get(id) ?? [];
    versions.push({ ...file, createdAt: this.now() });
    this.history.set(id, versions);

    const result: WriteResult = { ok: true, file: clone(file) };
    this.opResults.set(req.opId, result);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new NetworkError('respuesta perdida tras aplicar el PUT');
    }
    return clone(result);
  }

  async deleteFile(id: FileId, req: DeleteFileRequest): Promise<WriteResult> {
    const stored = this.opResults.get(req.opId);
    if (stored !== undefined) return clone(stored);

    const existing = this.files.get(id);
    if (existing === undefined) throw new ServerError(404, 'file_not_found', `no existe el fichero ${id}`);
    if (existing.version !== req.baseVersion) {
      return { ok: false, reason: 'version_conflict', current: clone(existing) };
    }
    if (existing.deleted) return { ok: true, file: clone(existing) };

    const file: RemoteFile = { ...existing, version: existing.version + 1, deleted: true, seq: ++this.seq };
    this.files.set(id, file);
    const versions = this.history.get(id) ?? [];
    versions.push({ ...file, createdAt: this.now() });
    this.history.set(id, versions);

    const result: WriteResult = { ok: true, file: clone(file) };
    this.opResults.set(req.opId, result);
    return clone(result);
  }

  async hasBlob(hash: string): Promise<boolean> {
    return this.blobs.has(hash);
  }

  async putBlob(hash: string, data: Uint8Array): Promise<void> {
    this.blobs.set(hash, data.slice());
  }

  async getBlob(hash: string): Promise<Uint8Array> {
    const data = this.blobs.get(hash);
    if (data === undefined) throw new ServerError(404, 'blob_not_found', `no existe el blob ${hash}`);
    return data.slice();
  }

  async listVersions(id: FileId): Promise<FileVersion[]> {
    const versions = this.history.get(id);
    if (versions === undefined) throw new ServerError(404, 'file_not_found', `no existe el fichero ${id}`);
    return [...versions].reverse().map((version) => clone(version));
  }

  subscribe(onHead: (seq: number) => void, onConnection: (connected: boolean) => void): () => void {
    this.headListeners.push(onHead);
    this.connectionListeners.push(onConnection);
    return () => {
      const headIndex = this.headListeners.indexOf(onHead);
      if (headIndex !== -1) this.headListeners.splice(headIndex, 1);
      const connectionIndex = this.connectionListeners.indexOf(onConnection);
      if (connectionIndex !== -1) this.connectionListeners.splice(connectionIndex, 1);
    };
  }

  private liveOccupant(path: string, id: FileId): RemoteFile | undefined {
    const key = pathKey(path);
    for (const file of this.files.values()) {
      if (file.id !== id && !file.deleted && pathKey(file.path) === key) return file;
    }
    return undefined;
  }
}

/** SHA-256 en hexadecimal minúsculo (síncrono con node:crypto para el doble de pruebas). */
function hashOf(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}
