// Fechas de las tareas en `<dataDir>/ages.json` (v1): normalización que nunca lanza al cargar y
// escritura atómica. No importa `electron`: se prueba con Node a secas.

import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Nombre del fichero de fechas dentro de `dataDir`. */
export const AGES_FILE = 'ages.json';

/** Versión del esquema de `ages.json`. */
export const AGES_VERSION = 1;

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.todo-tmp';

/** Contenido de `ages.json` ya normalizado. */
export interface AgesFile {
  /** Carpeta de tareas a la que pertenecen las fechas; null si no se conoce. */
  folder: string | null;
  /** Fecha de inicio por texto de tarea pendiente. */
  since: Record<string, string>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === code;
}

/** ¿Son la misma carpeta y las mismas fechas? */
export function sameAges(persisted: AgesFile, folder: string | null, since: Record<string, string>): boolean {
  if (persisted.folder !== folder) return false;
  const keys = Object.keys(persisted.since);
  if (keys.length !== Object.keys(since).length) return false;
  return keys.every((text) => persisted.since[text] === since[text]);
}

export class AgesStore {
  private readonly file: string;
  /** Cola de escrituras: dos guardados seguidos no entrelazan renombrados. */
  private writeChain: Promise<void> = Promise.resolve();

  /** La lectura falló con el fichero presente: no se escribe, o se pisarían fechas buenas. */
  private unreadable = false;

  /** `file`: ruta absoluta de `ages.json`. */
  constructor(file: string) {
    this.file = file;
  }

  /** Lee y normaliza; ausente → null, dañado o ilegible → avisa y null. */
  async load(): Promise<AgesFile | null> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return null;
      this.unreadable = true;
      console.error(
        `No se pudo leer «${this.file}»: ${errorMessage(error)}. Hasta el próximo arranque no se guardan fechas, para no perder las que tiene.`,
      );
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error) {
      console.error(`«${this.file}» no es JSON válido: ${errorMessage(error)}. Se empieza de cero.`);
      return null;
    }
    const root = asRecord(parsed);
    const rawSince = root === null ? null : asRecord(root['since']);
    if (root === null || root['version'] !== AGES_VERSION || rawSince === null) {
      console.error(`«${this.file}» no tiene el formato esperado. Se empieza de cero.`);
      return null;
    }
    const since: Record<string, string> = {};
    for (const [text, value] of Object.entries(rawSince)) {
      if (typeof value === 'string') since[text] = value;
      else console.error(`«${this.file}»: la fecha de «${text}» no es un texto; se descarta.`);
    }
    const folder = typeof root['folder'] === 'string' && root['folder'] !== '' ? root['folder'] : null;
    return { folder, since };
  }

  /** Guarda con escritura atómica; no hace nada si la carga no pudo leer el fichero. */
  save(folder: string | null, since: Record<string, string>): Promise<void> {
    if (this.unreadable) return Promise.resolve();
    return this.enqueue(() =>
      this.writeAtomicNow({ version: AGES_VERSION, folder, since }),
    );
  }

  /** Serializa las escrituras; un fallo no rompe la cola. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(task);
    this.writeChain = run.catch(() => {});
    return run;
  }

  private async writeAtomicNow(data: Record<string, unknown>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = this.file + TEMP_SUFFIX;
    try {
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(JSON.stringify(data, null, 2));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(tmp, this.file);
    } catch (error) {
      try {
        await rm(tmp, { force: true });
      } catch (cleanupError) {
        console.error(`No se pudo borrar el temporal «${tmp}»: ${errorMessage(cleanupError)}.`);
      }
      throw error;
    }
  }
}
