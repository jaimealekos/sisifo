// Escritura atómica y lectura tolerante a ficheros dañados, sobre node:fs/promises.

import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { t } from '../i18n/index.ts';

/** Resultado de leer un JSON: contenido, ausente o dañado (ya apartado). */
export type LoadResult =
  | { status: 'ok'; value: unknown }
  | { status: 'absent' }
  | { status: 'corrupt' };

/** Sufijo del fichero temporal de la escritura atómica. */
const TEMP_SUFFIX = '.tmp';

/** Intentos totales de `rename` ante bloqueos temporales en Windows. */
const RENAME_ATTEMPTS = 5;

/** Espera inicial entre reintentos de `rename`; se duplica en cada intento. */
const RENAME_INITIAL_DELAY_MS = 20;

/** Colas de escritura por fichero: dos guardados seguidos no entrelazan renombrados. */
const writeChains = new Map<string, Promise<void>>();

function isErrno(error: unknown, ...codes: string[]): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && codes.includes(code);
}

/** Mensaje único para cualquier fallo de escritura, con la ruta y la causa. */
function storageError(file: string, cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new Error(
    t('No se pudo guardar {file}: {detail}. Comprueba el espacio libre y los permisos de esa carpeta.', {
      file,
      detail,
    }),
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Renombra reintentando ante EPERM/EBUSY/EACCES, que en Windows provocan el
 * antivirus o el indexador al retener el fichero. Se exporta para poder probarla
 * con un `rename` simulado.
 */
export async function renameWithRetry(
  renameFn: (from: string, to: string) => Promise<void>,
  from: string,
  to: string,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await renameFn(from, to);
      return;
    } catch (error) {
      if (attempt >= RENAME_ATTEMPTS || !isErrno(error, 'EPERM', 'EBUSY', 'EACCES')) {
        throw error;
      }
      await wait(RENAME_INITIAL_DELAY_MS * 2 ** (attempt - 1));
    }
  }
}

/** Serializa las escrituras de un mismo fichero; un fallo no rompe la cola. */
function enqueue(file: string, task: () => Promise<void>): Promise<void> {
  const previous = writeChains.get(file) ?? Promise.resolve();
  const run = previous.then(task);
  const settled = run.catch(() => {});
  writeChains.set(file, settled);
  void settled.then(() => {
    if (writeChains.get(file) === settled) writeChains.delete(file);
  });
  return run;
}

/** Guarda `data` en `file` con tmp + rename, en cola por fichero. */
export function writeAtomic(file: string, data: string): Promise<void> {
  return enqueue(file, async () => {
    const tmp = file + TEMP_SUFFIX;
    try {
      await mkdir(dirname(file), { recursive: true });
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await renameWithRetry(rename, tmp, file);
    } catch (error) {
      try {
        await rm(tmp, { force: true });
      } catch (cleanupError) {
        if (!isErrno(cleanupError, 'ENOENT', 'ENOTDIR')) throw cleanupError;
      }
      throw storageError(file, error);
    }
  });
}

/** Borra `file` en la misma cola por fichero que `writeAtomic`, para no recrearlo. */
export function removeAtomic(file: string): Promise<void> {
  return enqueue(file, async () => {
    await rm(file, { force: true });
  });
}

/** Aparta un fichero dañado como `<f>.corrupt-<timestamp>`. */
export async function quarantineFile(file: string): Promise<void> {
  await rename(file, `${file}.corrupt-${Date.now()}`);
}

/** Lee y parsea `file`; ausente o JSON inválido (que se aparta) no lanzan. */
export async function loadJson(file: string): Promise<LoadResult> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return { status: 'absent' };
    throw error;
  }
  try {
    return { status: 'ok', value: JSON.parse(raw) as unknown };
  } catch {
    await quarantineFile(file);
    return { status: 'corrupt' };
  }
}
