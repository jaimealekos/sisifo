// Fichero de tareas `<carpeta>/tareas.md`: lectura, escritura atómica, comprobación de la carpeta
// y vigilancia por `fs.watch`. No importa `electron`: se prueba con Node a secas.
// Aquí el Markdown es solo texto; para las fechas de las tareas lo interpreta `host.ts`.

import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { watch as fsWatch } from 'node:fs';
import { join } from 'node:path';
import { t } from '../i18n/index.ts';

/** Nombre del fichero de tareas dentro de la carpeta elegida. */
export const TASKS_FILE = 'tareas.md';

/** Contenido inicial de un fichero de tareas recién creado. */
export const EMPTY_TASKS = '# Tareas\n';

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.todo-tmp';

/** Agrupación de avisos consecutivos del vigilante, en ms. */
export const WATCH_DEBOUNCE_MS = 300;

export type WatchListener = (eventType: string, filename: string | null) => void;
export interface WatchHandle {
  close(): void;
}
/** Vigilante inyectable; por defecto, `fs.watch` de la carpeta. */
export type WatchFn = (folder: string, listener: WatchListener) => WatchHandle;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const defaultWatch: WatchFn = (folder, listener) => {
  const watcher = fsWatch(folder, listener);
  watcher.on('error', (error) => {
    console.error(`No se pudo vigilar «${folder}»: ${messageOf(error)}. Se deja de vigilar.`);
    watcher.close();
  });
  return watcher;
};

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === code;
}

/** Lee `tareas.md`; si no existe lo crea con `EMPTY_TASKS`. */
export async function readTasks(folder: string): Promise<string> {
  const file = join(folder, TASKS_FILE);
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (!isErrno(error, 'ENOENT')) throw error;
  }
  await writeFile(file, EMPTY_TASKS, 'utf8');
  return EMPTY_TASKS;
}

/** Escribe `tareas.md` de forma atómica: temporal + rename. */
export async function writeTasks(folder: string, markdown: string): Promise<void> {
  const file = join(folder, TASKS_FILE);
  const tmp = file + TEMP_SUFFIX;
  try {
    await writeFile(tmp, markdown, 'utf8');
    await rename(tmp, file);
  } catch (error) {
    try {
      await rm(tmp, { force: true });
    } catch (cleanupError) {
      console.error(`No se pudo borrar el temporal «${tmp}»: ${messageOf(cleanupError)}.`);
    }
    throw error;
  }
}

/** null si `folder` existe y es una carpeta; si no, el mensaje que debe mostrar la interfaz. */
export async function checkFolder(folder: string): Promise<string | null> {
  const message = t('La carpeta «{folder}» no existe o no está disponible. Comprueba que está conectada o elige otra.', {
    folder,
  });
  try {
    const info = await stat(folder);
    return info.isDirectory() ? null : message;
  } catch (error) {
    console.error(`No se pudo comprobar «${folder}»: ${messageOf(error)}.`);
    return message;
  }
}

/**
 * Vigila la carpeta (no el fichero, que se sustituye al renombrar), filtra por `TASKS_FILE`,
 * agrupa avisos en `WATCH_DEBOUNCE_MS` y devuelve la función que deja de vigilar.
 */
export function watchTasks(folder: string, onChange: () => void, watch: WatchFn = defaultWatch): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const handle = watch(folder, (_event, filename) => {
    if (filename !== TASKS_FILE) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onChange();
    }, WATCH_DEBOUNCE_MS);
  });
  return () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    handle.close();
  };
}
