// Cambio de carpetas al arrancar, antes de abrir nada: con la marca `listo`, los datos pasan a
// `<datos>.anterior-<fecha>` y lo extraído a `<datos>`. Cada paso se puede reanudar tras un corte.
// Síncrono y solo con módulos de Node.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { KEPT_BROWSER_ITEMS, PREVIOUS_INFIX, READY_MARKER, STAGING_SUFFIX, SUITE_DIR, TARGETS_FILE } from './layout.ts';
import type { TargetsRecord } from './layout.ts';

/** Carpetas de trabajo ya colocadas por una restauración que no se aplicó: se quedan donde están. */
export interface PlacedFolders {
  /** En otra ruta: ninguna app las usa. */
  leftFolders: string[];
  /** En su ruta de siempre: las apps las usan. */
  usedFolders: string[];
}

export type ApplyResult =
  | { status: 'none' }
  /** Extracción a medias borrada: siguen los datos de antes. */
  | ({ status: 'discarded' } & PlacedFolders)
  | { status: 'restored'; previousDir: string; warnings: string[] }
  /**
   * No se aplicó. `keptDir`: datos anteriores guardados aparte, si puede faltar algo en los que se abren.
   */
  | ({ status: 'rolled-back'; error: string; keptDir: string | null } & PlacedFolders);

export interface ApplyOperations {
  rename(from: string, to: string): void;
}

/** Nombre provisional de una carpeta de trabajo a medio extraer. */
const PROVISIONAL = new RegExp(`\\${STAGING_SUFFIX}(-\\d+)?$`);

/** Fecha de una carpeta de datos anteriores; otro final es de una carpeta que no se toca. */
const PREVIOUS_STAMP = /^\d{4}-\d{2}-\d{2}(-\d+)*$/;
/** Final de los datos anteriores que se conservan aunque haya otra restauración. */
const KEPT_SUFFIX = '-conservados';

/** Errores de Windows cuando otro proceso aún tiene abierta la carpeta. */
const BUSY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const BUSY_RETRY_MS = 250;

/** Cambio de nombre que espera hasta `capMs` a que el Sísifo anterior termine de cerrarse. */
export function patientRename(capMs: number, rename: ApplyOperations['rename'] = renameSync): ApplyOperations['rename'] {
  return (from, to) => {
    const deadline = Date.now() + capMs;
    for (;;) {
      try {
        rename(from, to);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (!BUSY_CODES.has(code) || Date.now() >= deadline) throw error;
        // Espera síncrona: aún no se ha abierto nada y el arranque depende de esto.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, BUSY_RETRY_MS);
      }
    }
  };
}

/**
 * Hay una restauración completa por aplicar. Una extracción sin marca puede ser la que otro Sísifo
 * está haciendo ahora mismo: solo se descarta con el bloqueo de instancia única tomado.
 */
export function restoreReady(dataRoot: string): boolean {
  const root = resolve(dataRoot);
  return existsSync(join(root, READY_MARKER)) || existsSync(join(root + STAGING_SUFFIX, READY_MARKER));
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function remove(path: string): void {
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** La marca se quita primero: un borrado cortado no puede dejar por buena una extracción incompleta. */
function removeStaging(staging: string): PlacedFolders {
  const placed = removeTargets(staging);
  remove(join(staging, READY_MARKER));
  remove(staging);
  return placed;
}

/**
 * Borra las carpetas de trabajo a medio extraer, solo las que llevan nombre provisional. Devuelve
 * las ya colocadas en su sitio, que no se tocan.
 */
function removeTargets(staging: string): PlacedFolders {
  const file = join(staging, TARGETS_FILE);
  if (!existsSync(file)) return { leftFolders: [], usedFolders: [] };
  let record: Partial<Record<keyof TargetsRecord, unknown>> | null;
  try {
    record = JSON.parse(readFileSync(file, 'utf8')) as typeof record;
  } catch {
    return { leftFolders: [], usedFolders: [] }; // apunte cortado a medias: quedan sin usar, con su nombre provisional
  }
  const paths = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string' && isAbsolute(path)) : [];
  for (const path of paths(record?.provisional)) {
    if (PROVISIONAL.test(basename(path))) remove(path);
  }
  const present = (value: unknown): string[] => paths(value).filter((path) => existsSync(path));
  return { leftFolders: present(record?.placed), usedFolders: present(record?.original) };
}

/** Nombre, en la marca, de la carpeta para los datos anteriores; null si no es uno válido. */
function readMarker(marker: string, dataRoot: string): string | null {
  let name: string;
  try {
    name = readFileSync(marker, 'utf8').trim();
  } catch {
    return null; // ilegible: quien llama decide sin ella
  }
  return name === basename(name) && name.startsWith(basename(dataRoot) + PREVIOUS_INFIX)
    ? join(dirname(dataRoot), name)
    : null;
}

/** Nombres de las carpetas de datos anteriores, de la más vieja a la más reciente. */
function previousNames(dataRoot: string): string[] {
  const prefix = basename(dataRoot) + PREVIOUS_INFIX;
  return readdirSync(dirname(dataRoot))
    .filter((name) => name.startsWith(prefix) && PREVIOUS_STAMP.test(name.slice(prefix.length)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** Sin marca que valga: siguen los datos de antes, y si no están en su sitio se devuelven a él. */
function abandon(dataRoot: string, ops: ApplyOperations): ApplyResult {
  const staging = dataRoot + STAGING_SUFFIX;
  const unreadableMarker = existsSync(join(staging, READY_MARKER));
  const latest = previousNames(dataRoot).at(-1);
  let keptDir: string | null = null;
  if (existsSync(dataRoot)) {
    // Los datos que hay pueden ser unos vacíos creados tras un corte: los anteriores se apartan
    // para que otra restauración no los borre.
    if (unreadableMarker && latest !== undefined) keptDir = keep(dataRoot, latest, ops);
  } else {
    if (latest === undefined && unreadableMarker) {
      // La extracción está completa y es lo único que hay.
      ops.rename(staging, dataRoot);
      return finish(dataRoot, ops);
    }
    if (latest !== undefined) ops.rename(join(dirname(dataRoot), latest), dataRoot);
  }
  const folders = removeStaging(staging);
  if (!unreadableMarker) return { status: 'discarded', ...folders };
  return { status: 'rolled-back', error: 'La marca de la restauración no se puede leer.', keptDir, ...folders }; // sin traducir
}

/** Cambia el nombre de unos datos anteriores para que no se borren; devuelve dónde quedan. */
function keep(dataRoot: string, name: string, ops: ApplyOperations): string {
  const from = join(dirname(dataRoot), name);
  let to = from + KEPT_SUFFIX;
  for (let n = 2; existsSync(to); n++) to = `${from}${KEPT_SUFFIX}-${n}`;
  try {
    ops.rename(from, to);
    return to;
  } catch {
    return from; // sigue con su nombre: se avisa igual de dónde está
  }
}

/** Recupera el navegador de los datos anteriores, borra los más viejos y quita la marca. */
function finish(dataRoot: string, ops: ApplyOperations): ApplyResult {
  const marker = join(dataRoot, READY_MARKER);
  const previous = readMarker(marker, dataRoot);
  const done = (): void => {
    remove(join(dataRoot, TARGETS_FILE));
    remove(marker);
  };
  const warnings: string[] = [];
  if (previous === null || !existsSync(previous)) {
    done();
    return { status: 'restored', previousDir: '', warnings: ['No se encuentran los datos anteriores.'] }; // sin traducir
  }
  const moved: [string, string][] = [];
  try {
    for (const name of KEPT_BROWSER_ITEMS) {
      const from = join(previous, SUITE_DIR, name);
      const to = join(dataRoot, SUITE_DIR, name);
      if (!existsSync(from)) {
        // Lo movió un arranque anterior que se cortó: la copia nunca lo trae. Si hay que deshacer, vuelve.
        if (existsSync(to)) moved.push([from, to]);
        continue;
      }
      if (existsSync(to)) continue;
      mkdirSync(dirname(to), { recursive: true });
      ops.rename(from, to);
      moved.push([from, to]);
    }
  } catch (error) {
    return undo(dataRoot, previous, moved, describe(error), ops);
  }
  for (const name of previousNames(dataRoot)) {
    // Los que comparten fecha con el bueno se conservan: pueden ser datos apartados al reanudar.
    if (name === basename(previous) || name.startsWith(`${basename(previous)}-`)) continue;
    try {
      remove(join(dirname(dataRoot), name));
    } catch (error) {
      warnings.push(describe(error));
    }
  }
  done();
  return { status: 'restored', previousDir: previous, warnings };
}

/** Vuelve a los datos de antes tras un fallo; si no puede, se queda con los nuevos. */
function undo(
  dataRoot: string,
  previous: string,
  moved: readonly [string, string][],
  error: string,
  ops: ApplyOperations,
): ApplyResult {
  const staging = dataRoot + STAGING_SUFFIX;
  try {
    for (const [from, to] of moved) ops.rename(to, from);
    ops.rename(dataRoot, staging);
  } catch (failure) {
    remove(join(dataRoot, TARGETS_FILE));
    remove(join(dataRoot, READY_MARKER));
    return { status: 'restored', previousDir: previous, warnings: [error, describe(failure)] };
  }
  return restorePrevious(dataRoot, previous, error, ops);
}

/** Con los datos fuera de su sitio: devuelve los anteriores y borra lo extraído. */
function restorePrevious(dataRoot: string, previous: string, error: string, ops: ApplyOperations): ApplyResult {
  // Si este cambio falla no hay datos en su sitio: se lanza para que Sísifo no arranque vacío; en
  // el siguiente arranque se reanuda con lo extraído.
  if (existsSync(previous)) ops.rename(previous, dataRoot);
  // Sin datos en su sitio, lo extraído es lo único que hay: no se borra.
  if (!existsSync(dataRoot)) throw new Error(error);
  return { status: 'rolled-back', error, keptDir: null, ...removeStaging(dataRoot + STAGING_SUFFIX) };
}

/** Más allá de esto, el apunte es de un proceso muerto cuyo número se ha reutilizado. */
const GUARD_MAX_AGE_MS = 10 * 60_000;
/** Recién creado y aún vacío: otro proceso está a punto de escribir su número. */
const GUARD_WRITE_MS = 5000;

function guardIsAlive(file: string): boolean {
  try {
    const age = Date.now() - statSync(file).mtimeMs;
    if (age > GUARD_MAX_AGE_MS) return false;
    const text = readFileSync(file, 'utf8');
    if (text === '') return age < GUARD_WRITE_MS;
    const pid = Number(text);
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0); // no lo cierra: solo comprueba que existe
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'; // existe, pero es de otro usuario
  }
}

/**
 * Ejecuta `task` si ningún otro proceso está aplicando la restauración; si lo hay, null. El bloqueo
 * de instancia de Electron no sirve aquí: vive dentro de la carpeta que hay que cambiar de nombre.
 */
export function applyAlone<T>(dataRoot: string, task: () => T): T | null {
  const file = `${resolve(dataRoot)}${STAGING_SUFFIX}.pid`;
  if (existsSync(file) && !guardIsAlive(file)) remove(file);
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null;
    throw error;
  }
  try {
    return task();
  } finally {
    remove(file);
  }
}

/**
 * Aplica o descarta la restauración pendiente. Llamar antes de escribir nada en `dataRoot` y sin
 * otra instancia en marcha. Lanza solo si los datos no han podido volver a su sitio.
 */
export function applyPendingRestore(dataRoot: string, ops: ApplyOperations = { rename: renameSync }): ApplyResult {
  const root = resolve(dataRoot);
  const staging = root + STAGING_SUFFIX;
  if (existsSync(join(root, READY_MARKER))) return finish(root, ops);
  if (!existsSync(staging)) return { status: 'none' };
  const marker = join(staging, READY_MARKER);
  const previous = existsSync(marker) ? readMarker(marker, root) : null;
  if (previous === null) return abandon(root, ops);
  if (existsSync(root)) {
    // Si `previous` ya existe, un corte dejó allí los datos de antes y algo ha creado otros después:
    // estos se apartan con otro nombre y se conservan los dos.
    let aside = previous;
    for (let n = 2; existsSync(aside); n++) aside = `${previous}-${n}`;
    try {
      ops.rename(root, aside);
    } catch (error) {
      return { status: 'rolled-back', error: describe(error), keptDir: null, ...removeStaging(staging) };
    }
  }
  try {
    ops.rename(staging, root);
  } catch (error) {
    return restorePrevious(root, previous, describe(error), ops);
  }
  return finish(root, ops);
}
