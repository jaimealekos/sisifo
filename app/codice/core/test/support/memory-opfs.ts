// Doble en memoria de FileSystemDirectoryHandle (OPFS) para las pruebas del adaptador de navegador.

import type { DirHandle, FileHandle } from '../../src/adapters/browser/opfs-fs.ts';

const encoder = new TextEncoder();

let clock = 0;

function notFound(message: string): DOMException {
  return new DOMException(message, 'NotFoundError');
}

function typeMismatch(message: string): DOMException {
  return new DOMException(message, 'TypeMismatchError');
}

interface Writable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export class MemoryFileHandle implements FileHandle {
  readonly kind = 'file' as const;
  readonly name: string;
  private data: Uint8Array;
  private mtime: number;
  private readonly owner: MemoryDirHandle;

  constructor(owner: MemoryDirHandle, name: string) {
    this.owner = owner;
    this.name = name;
    this.data = new Uint8Array(0);
    this.mtime = 0;
  }

  async getFile(): Promise<{
    size: number;
    lastModified: number;
    arrayBuffer(): Promise<ArrayBuffer>;
  }> {
    const snapshot = this.data.slice();
    return {
      size: snapshot.length,
      lastModified: this.mtime,
      // Como File de OPFS: cada llamada devuelve una copia, no el búfer compartido.
      arrayBuffer: async () => snapshot.slice().buffer as ArrayBuffer,
    };
  }

  async createWritable(): Promise<Writable> {
    let chunks: Uint8Array[] = [];
    return {
      write: async (data: Uint8Array) => {
        if (this.owner.failWrites.has(this.name)) {
          throw new Error(`fallo simulado al escribir «${this.name}»`);
        }
        chunks.push(data.slice());
      },
      // close sustituye el contenido completo: sin write() deja el fichero en 0 bytes.
      close: async () => {
        const total = chunks.reduce((size, chunk) => size + chunk.length, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        this.data = merged;
        this.mtime = ++clock;
        chunks = [];
      },
      abort: async () => {
        chunks = [];
      },
    };
  }
}

export class MemoryDirHandle implements DirHandle {
  readonly kind = 'directory' as const;
  readonly name: string;
  readonly children = new Map<string, MemoryDirHandle | MemoryFileHandle>();
  /** Nombres de fichero de este directorio cuya escritura fallará, tanto en el temporal como en el destino. */
  readonly failWrites = new Set<string>();
  /** Si se asigna, `entries()` lanza al iterar (criterio 4 del contrato). */
  entriesError: Error | null = null;

  constructor(name = '') {
    this.name = name;
  }

  async getDirectoryHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<MemoryDirHandle> {
    const existing = this.children.get(name);
    if (existing !== undefined) {
      if (existing.kind === 'directory') return existing;
      throw typeMismatch(`«${name}» ya existe y no es una carpeta`);
    }
    if (!opts?.create) throw notFound(`no existe la carpeta «${name}»`);
    const dir = new MemoryDirHandle(name);
    this.children.set(name, dir);
    return dir;
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<MemoryFileHandle> {
    const existing = this.children.get(name);
    if (existing !== undefined) {
      if (existing.kind === 'file') return existing;
      throw typeMismatch(`«${name}» ya existe y no es un fichero`);
    }
    if (!opts?.create) throw notFound(`no existe el fichero «${name}»`);
    const file = new MemoryFileHandle(this, name);
    this.children.set(name, file);
    return file;
  }

  async removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void> {
    const existing = this.children.get(name);
    if (existing === undefined) throw notFound(`no existe «${name}»`);
    if (existing.kind === 'directory' && existing.children.size > 0 && !opts?.recursive) {
      throw new DOMException(`la carpeta «${name}» no está vacía`, 'InvalidModificationError');
    }
    this.children.delete(name);
  }

  async *entries(): AsyncIterable<[string, MemoryDirHandle | MemoryFileHandle]> {
    if (this.entriesError !== null) throw this.entriesError;
    for (const [name, child] of this.children) yield [name, child];
  }
}

/** Crea la raíz del OPFS en memoria. */
export function createMemoryRoot(): MemoryDirHandle {
  return new MemoryDirHandle('');
}

/** Codifica texto a UTF-8 para las pruebas. */
export function encode(text: string): Uint8Array {
  return encoder.encode(text);
}
