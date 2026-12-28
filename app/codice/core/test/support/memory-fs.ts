// Doble en memoria de VaultFs para las pruebas. Reutilizable por core-engine y otros módulos.

import type { FileStat, VaultFs } from '../../src/types.ts';
import { FileNotFoundError } from '../../src/errors.ts';

interface MemoryFile {
  data: Uint8Array;
  mtime: number;
}

const encoder = new TextEncoder();

/**
 * VaultFs en memoria. `clock` decide el mtime de cada escritura; por defecto un
 * contador que sube 1 por escritura. Los renombrados conservan el mtime.
 */
export class MemoryVaultFs implements VaultFs {
  available = true;
  readonly files = new Map<string, MemoryFile>();
  /** Rutas que el doble declara inválidas (p. ej. colisiones NFC) para probar fileStates. */
  readonly invalid: { path: string; reason: string }[] = [];
  /** Número de llamadas a read(); permite comprobar que el escáner no lee de más. */
  readCount = 0;

  private readonly clock: () => number;

  constructor(files: Record<string, string | Uint8Array> = {}, clock?: () => number) {
    let tick = 0;
    this.clock = clock ?? (() => ++tick);
    for (const [path, data] of Object.entries(files)) {
      this.files.set(path, {
        data: typeof data === 'string' ? encoder.encode(data) : data.slice(),
        mtime: this.clock(),
      });
    }
  }

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async list(): Promise<Map<string, FileStat>> {
    const result = new Map<string, FileStat>();
    for (const [path, file] of this.files) {
      result.set(path, { size: file.data.length, mtime: file.mtime });
    }
    return result;
  }

  async invalidPaths(): Promise<{ path: string; reason: string }[]> {
    return this.invalid.map((item) => ({ ...item }));
  }

  async stat(path: string): Promise<FileStat | null> {
    const file = this.files.get(path);
    return file === undefined ? null : { size: file.data.length, mtime: file.mtime };
  }

  async read(path: string): Promise<Uint8Array> {
    this.readCount += 1;
    const file = this.files.get(path);
    if (file === undefined) throw new FileNotFoundError(path);
    return file.data.slice();
  }

  async write(path: string, data: Uint8Array): Promise<FileStat> {
    const mtime = this.clock();
    this.files.set(path, { data: data.slice(), mtime });
    return { size: data.length, mtime };
  }

  async move(from: string, to: string): Promise<FileStat> {
    const file = this.files.get(from);
    if (file === undefined) throw new FileNotFoundError(from);
    this.files.delete(from);
    this.files.set(to, file);
    return { size: file.data.length, mtime: file.mtime };
  }

  async trash(path: string): Promise<void> {
    const file = this.files.get(path);
    if (file === undefined) return;
    this.files.delete(path);
    this.files.set(`.trash/${path}`, file);
  }
}
