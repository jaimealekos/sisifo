// Registro de sincronización de un vault en `.codice/local/sync-log.json`,
// con escritura atómica (como el índice). No importa `electron`: se puede probar con Node.
//

import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { JournalStore, SyncLogEntry } from '@codice/core';
import { isErrno } from './fs-errors.ts';

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.codice-tmp';

/** Forma mínima de una entrada: un `at`/`action`/`direction` válidos. */
function isEntry(value: unknown): value is SyncLogEntry {
  if (value === null || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.at === 'number' &&
    typeof entry.action === 'string' &&
    (entry.direction === 'up' || entry.direction === 'down' || entry.direction === 'none')
  );
}

export class JournalFileStore implements JournalStore {
  private readonly file: string;
  /** Cola de escrituras: dos guardados simultáneos no entrelazan sus renombrados. */
  private queue: Promise<void> = Promise.resolve();

  /** `file`: ruta absoluta de `sync-log.json`. */
  constructor(file: string) {
    this.file = file;
  }

  /** Fichero ausente → []; JSON corrupto o que no es una lista → [] con aviso. */
  async load(): Promise<SyncLogEntry[]> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return [];
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      console.error(`El registro de sincronización ${this.file} no es JSON válido; se empieza de cero.`);
      return [];
    }
    if (!Array.isArray(value)) {
      console.error(`El registro de sincronización ${this.file} no es una lista; se empieza de cero.`);
      return [];
    }
    const valid = value.filter(isEntry);
    const dropped = value.length - valid.length;
    if (dropped > 0) {
      console.error(`El registro de sincronización ${this.file} tiene ${dropped} entradas inválidas; se descartan.`);
    }
    return valid;
  }

  /** Guarda las entradas con escritura atómica, serializando los guardados. */
  save(entries: SyncLogEntry[]): Promise<void> {
    const run = this.queue.then(() => this.writeAtomic(entries));
    // Un fallo no debe romper la cola; el error sí llega a quien llamó.
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async writeAtomic(entries: SyncLogEntry[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = this.file + TEMP_SUFFIX;
    try {
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(JSON.stringify(entries));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(tmp, this.file);
    } catch (error) {
      try {
        await rm(tmp, { force: true });
      } catch (cleanupError) {
        if (!isErrno(cleanupError, 'ENOENT', 'ENOTDIR')) throw cleanupError;
      }
      throw error;
    }
  }
}
