// Índice local persistente en un JSON escrito de forma atómica (IndexStore sobre Node).

import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { retryRename, TEMP_SUFFIX } from './vault-fs.ts';
import { t } from '../../i18n/index.ts';
import type { FileId, IndexCommit, IndexEntry, IndexSnapshot, IndexStore } from '../../types.ts';

interface StoredIndex {
  format: 1;
  cursor: number;
  entries: IndexEntry[];
}

const FORMAT = 1;

function isErrno(error: unknown, ...codes: string[]): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code !== undefined && codes.includes(code);
}

function isEntry(value: unknown): value is IndexEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.path === 'string' &&
    typeof entry.version === 'number'
  );
}

function damagedIndex(file: string): Error {
  return new Error(t('índice local dañado en {file}: bórralo para reconstruirlo', { file }));
}

function parseIndex(raw: string, file: string): StoredIndex {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw damagedIndex(file);
  }
  if (typeof value !== 'object' || value === null) throw damagedIndex(file);
  const data = value as Record<string, unknown>;
  if (
    data.format !== FORMAT ||
    typeof data.cursor !== 'number' ||
    !Array.isArray(data.entries) ||
    !data.entries.every(isEntry)
  ) {
    throw damagedIndex(file);
  }
  return { format: FORMAT, cursor: data.cursor, entries: data.entries as IndexEntry[] };
}

export class NodeIndexStore implements IndexStore {
  private readonly file: string;
  private entries = new Map<FileId, IndexEntry>();
  private cursor = 0;
  private loaded = false;
  private queue: Promise<void> = Promise.resolve();

  /** `file`: ruta absoluta del JSON del índice (fuera del vault; la elige la app). */
  constructor(file: string) {
    this.file = file;
  }

  /** Lee el índice; se serializa con los commit en la misma cola. */
  async load(): Promise<IndexSnapshot> {
    const run = this.queue.then(() => this.readFromDisk());
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readFromDisk(): Promise<IndexSnapshot> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) {
        this.entries = new Map();
        this.cursor = 0;
        this.loaded = true;
        return { cursor: 0, entries: [] };
      }
      throw error;
    }
    const data = parseIndex(raw, this.file);
    this.entries = new Map(data.entries.map((entry): [FileId, IndexEntry] => [entry.id, entry]));
    this.cursor = data.cursor;
    this.loaded = true;
    return { cursor: this.cursor, entries: [...this.entries.values()] };
  }

  /** Aplica el lote completo de forma atómica; las llamadas se serializan en una cola. */
  commit(batch: IndexCommit): Promise<void> {
    const run = this.queue.then(() => this.apply(batch));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async apply(batch: IndexCommit): Promise<void> {
    await this.ensureLoaded();
    const previousEntries = new Map(this.entries);
    const previousCursor = this.cursor;
    try {
      for (const entry of batch.put ?? []) this.entries.set(entry.id, entry);
      for (const id of batch.remove ?? []) this.entries.delete(id);
      if (batch.cursor !== undefined) this.cursor = batch.cursor;
      await this.persist();
    } catch (error) {
      this.entries = previousEntries;
      this.cursor = previousCursor;
      throw error;
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.readFromDisk();
  }

  private async persist(): Promise<void> {
    const data: StoredIndex = {
      format: FORMAT,
      cursor: this.cursor,
      entries: [...this.entries.values()],
    };
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = this.file + TEMP_SUFFIX;
    try {
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(JSON.stringify(data));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await retryRename(rename, tmp, this.file, '.codice/local/index.json');
    } catch (error) {
      await this.removeTmp(tmp);
      throw error;
    }
  }

  /** Borra el temporal de escritura; el resto de errores no se silencian. */
  private async removeTmp(tmp: string): Promise<void> {
    try {
      await rm(tmp, { force: true });
    } catch (error) {
      if (!isErrno(error, 'ENOENT', 'ENOTDIR')) throw error;
    }
  }
}
