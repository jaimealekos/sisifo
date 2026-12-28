// Implementación de VaultFs sobre el Origin Private File System (OPFS) de la PWA.

import { FileNotFoundError, InvalidPathError } from '../../errors.ts';
import { checkPath } from '../../paths/paths.ts';
import { t } from '../../i18n/index.ts';
import type { FileStat, VaultFs } from '../../types.ts';

/** Subconjunto de la API de OPFS que se usa (para poder probar con un doble). */
export interface DirHandle {
  kind: 'directory';
  name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, DirHandle | FileHandle]>;
}

export interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<{ size: number; lastModified: number; arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
}

/** Sufijo del fichero temporal de la escritura. */
const TEMP_SUFFIX = '.codice-tmp';

function isNamedError(error: unknown, name: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === name
  );
}

function isNotFound(error: unknown): boolean {
  return isNamedError(error, 'NotFoundError');
}

function isTypeMismatch(error: unknown): boolean {
  return isNamedError(error, 'TypeMismatchError');
}

function toStat(info: { size: number; lastModified: number }): FileStat {
  return { size: info.size, mtime: Math.floor(info.lastModified) };
}

/** Mensaje para rutas que no son un fichero (carpeta o paso por un fichero). */
function pathError(action: 'read' | 'stat', vaultPath: string, error: unknown): Error {
  const rawName = (error as { name?: unknown }).name;
  const name = typeof rawName === 'string' ? rawName : t('error del sistema');
  const message =
    action === 'stat'
      ? t('No se pudo leer la información de «{path}»: {code}. Revisa que la ruta sea un fichero.', { path: vaultPath, code: name })
      : t('No se pudo leer «{path}»: {code}. Revisa que la ruta sea un fichero.', { path: vaultPath, code: name });
  return new Error(message, { cause: error });
}

/** Divide una ruta de vault validada en sus carpetas y el nombre final. */
function splitVaultPath(vaultPath: string): { dirs: string[]; name: string } {
  const failure = checkPath(vaultPath);
  if (failure !== null) throw new InvalidPathError(vaultPath, failure.detail);
  const segments = vaultPath.split('/');
  const name = segments.pop() as string;
  return { dirs: segments, name };
}

export class OpfsVaultFs implements VaultFs {
  private readonly root: DirHandle;

  /** root: carpeta del vault dentro de OPFS. */
  constructor(root: DirHandle) {
    this.root = root;
  }

  /** Abre (creándola si falta) `codice/vaults/<vaultName>` en navigator.storage.getDirectory(). */
  static async open(vaultName: string): Promise<OpfsVaultFs> {
    const storage = (globalThis as { navigator?: { storage?: StorageManager } }).navigator?.storage;
    if (storage === undefined || typeof storage.getDirectory !== 'function') {
      throw new Error(t('Este navegador no ofrece OPFS (navigator.storage.getDirectory); no se puede abrir el vault.'));
    }
    let dir: FileSystemDirectoryHandle = await storage.getDirectory();
    dir = await dir.getDirectoryHandle('codice', { create: true });
    dir = await dir.getDirectoryHandle('vaults', { create: true });
    dir = await dir.getDirectoryHandle(vaultName, { create: true });
    // DirHandle es el subset de FileSystemDirectoryHandle que usa el módulo; solo difieren
    // en el tipo de write (Uint8Array frente a FileSystemWriteChunkType), de ahí el cast.
    return new OpfsVaultFs(dir as unknown as DirHandle);
  }

  /** Recorre `segments` desde la raíz; `create` decide si crea las carpetas que falten. */
  private async navigate(segments: string[], create: boolean): Promise<DirHandle> {
    let dir = this.root;
    for (const segment of segments) {
      dir = await dir.getDirectoryHandle(segment, create ? { create: true } : undefined);
    }
    return dir;
  }

  private async locate(
    vaultPath: string,
    create: boolean,
  ): Promise<{ dir: DirHandle; name: string }> {
    const { dirs, name } = splitVaultPath(vaultPath);
    return { dir: await this.navigate(dirs, create), name };
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.root.entries()[Symbol.asyncIterator]().next();
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<Map<string, FileStat>> {
    const result = new Map<string, FileStat>();
    const walk = async (dir: DirHandle, prefix: string): Promise<void> => {
      for await (const [name, handle] of dir.entries()) {
        const path = prefix + name;
        if (handle.kind === 'directory') {
          await walk(handle, path + '/');
        } else {
          result.set(path, toStat(await handle.getFile()));
        }
      }
    };
    await walk(this.root, '');
    return result;
  }

  async stat(vaultPath: string): Promise<FileStat | null> {
    try {
      const { dir, name } = await this.locate(vaultPath, false);
      return toStat(await (await dir.getFileHandle(name)).getFile());
    } catch (error) {
      if (isNotFound(error)) return null;
      if (isTypeMismatch(error)) throw pathError('stat', vaultPath, error);
      throw error;
    }
  }

  async read(vaultPath: string): Promise<Uint8Array> {
    try {
      const { dir, name } = await this.locate(vaultPath, false);
      const file = await (await dir.getFileHandle(name)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(vaultPath);
      if (isTypeMismatch(error)) throw pathError('read', vaultPath, error);
      throw error;
    }
  }

  async write(vaultPath: string, data: Uint8Array): Promise<FileStat> {
    const { dir, name } = await this.locate(vaultPath, true);
    const tmpName = name + TEMP_SUFFIX;
    try {
      const tmp = await dir.getFileHandle(tmpName, { create: true });
      const writable = await tmp.createWritable();
      try {
        await writable.write(data);
        await writable.close();
      } catch (error) {
        await writable.abort();
        throw error;
      }

      const content = new Uint8Array(await (await tmp.getFile()).arrayBuffer());
      const target = await dir.getFileHandle(name, { create: true });
      const output = await target.createWritable();
      try {
        await output.write(content);
        await output.close();
      } catch (error) {
        await output.abort();
        throw error;
      }
    } finally {
      try {
        await dir.removeEntry(tmpName);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    return toStat(await (await dir.getFileHandle(name)).getFile());
  }

  async move(from: string, to: string): Promise<FileStat> {
    if (from === to) {
      const existing = await this.stat(from);
      if (existing === null) throw new FileNotFoundError(from);
      return existing;
    }
    const data = await this.read(from);
    const written = await this.write(to, data);
    const { dir, name } = await this.locate(from, false);
    await dir.removeEntry(name);
    await this.removeEmptyDirs(splitVaultPath(from).dirs);
    return written;
  }

  /** Borra las carpetas vacías que quedan desde la más profunda hasta la raíz (sin borrar la raíz). */
  private async removeEmptyDirs(segments: string[]): Promise<void> {
    if (segments.length === 0) return;
    let dir: DirHandle;
    try {
      dir = await this.navigate(segments, false);
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    for await (const _entry of dir.entries()) {
      return;
    }
    const parent = await this.navigate(segments.slice(0, -1), false);
    await parent.removeEntry(segments[segments.length - 1] as string);
    await this.removeEmptyDirs(segments.slice(0, -1));
  }

  async trash(vaultPath: string): Promise<void> {
    if ((await this.stat(vaultPath)) === null) return;
    await this.removeRecursive('.trash/' + vaultPath);
    await this.move(vaultPath, '.trash/' + vaultPath);
  }

  private async removeRecursive(vaultPath: string): Promise<void> {
    let target: { dir: DirHandle; name: string };
    try {
      target = await this.locate(vaultPath, false);
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    try {
      await target.dir.removeEntry(target.name, { recursive: true });
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
}

/**
 * Pide almacenamiento persistente (navigator.storage.persist).
 * Devuelve si se concedió; false si la API no existe o si persist() falla.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = (globalThis as { navigator?: { storage?: StorageManager } }).navigator?.storage;
  if (storage === undefined || typeof storage.persist !== 'function') return false;
  try {
    return await storage.persist();
  } catch {
    return false;
  }
}
