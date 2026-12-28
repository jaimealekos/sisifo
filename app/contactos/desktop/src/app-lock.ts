// Bloqueo de datos por carpeta (`app.lock`): un solo proceso usa una carpeta a la vez.
// Copia idéntica en memento/desktop/src y codice/desktop/src.

import { randomBytes } from 'node:crypto';
import { link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const LOCK_FILE = 'app.lock';
// Tope de reintentos ante carreras entre procesos; con dos contendientes basta uno o dos.
const MAX_ATTEMPTS = 10;

export class AppLockedError extends Error {
  readonly pid: number;
  readonly holder: string;

  constructor(pid: number, holder: string) {
    super(`Los datos están en uso por ${holder} (PID ${pid}). Ciérralo o usa esa ventana.`); // sin traducir: la suite solo usa el PID
    this.name = 'AppLockedError';
    this.pid = pid;
    this.holder = holder;
  }
}

export interface AppLock {
  release(): Promise<void>;
}

export interface LockDeps {
  pid: number;
  isAlive(pid: number): boolean;
  now(): number;
}

interface LockInfo {
  pid: number;
  holder: string;
  startedAt: number;
}

const defaultDeps: LockDeps = {
  pid: process.pid,
  isAlive: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // ESRCH: no existe ningún proceso con ese PID → muerto.
      // EPERM: existe pero no podemos señalarlo → vivo.
      // Cualquier otro error es indeterminado; ser conservador y considerarlo vivo.
      if (code === 'ESRCH') return false;
      return true;
    }
  },
  now: Date.now,
};

function randomSuffix(): string {
  return randomBytes(6).toString('hex');
}

function parseLock(raw: string): LockInfo | null {
  try {
    const value = JSON.parse(raw) as Partial<LockInfo>;
    if (typeof value.pid !== 'number' || !Number.isInteger(value.pid) || value.pid <= 0) return null;
    if (typeof value.holder !== 'string') return null;
    return {
      pid: value.pid,
      holder: value.holder,
      startedAt: typeof value.startedAt === 'number' ? value.startedAt : 0,
    };
  } catch {
    return null;
  }
}

async function ensureDataDir(dataDir: string): Promise<void> {
  try {
    await mkdir(dataDir, { recursive: true });
  } catch (error) {
    throw new Error(
      `No se pudo crear la carpeta de datos ${dataDir}: ${(error as Error).message}. Comprueba los permisos.`,
      { cause: error },
    );
  }
}

/** Lee el texto del lock; null solo si no existe. Otros errores (EACCES, EPERM, EBUSY…) se relanzan. */
async function readLockText(lockPath: string): Promise<string | null> {
  try {
    return await readFile(lockPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(
      `No se pudo leer el bloqueo ${lockPath}: ${(error as Error).message}. Comprueba los permisos de la carpeta de datos.`,
      { cause: error },
    );
  }
}

async function readLock(lockPath: string): Promise<LockInfo | null> {
  const raw = await readLockText(lockPath);
  return raw === null ? null : parseLock(raw);
}

/** true si el lock reclamado sigue siendo el mismo que leímos (pid y arranque, o bytes iguales). */
function sameLock(before: string, after: string | null): boolean {
  if (after === null) return false;
  if (before === after) return true;
  const first = parseLock(before);
  const second = parseLock(after);
  return first !== null && second !== null && first.pid === second.pid && first.startedAt === second.startedAt;
}

/** Publica el lock de forma atómica: escribe un temporal propio y lo enlaza con `link`. */
async function tryPublish(dataDir: string, lockPath: string, pid: number, content: string): Promise<boolean> {
  const tempPath = join(dataDir, `${LOCK_FILE}.${pid}.${randomSuffix()}.tmp`);
  try {
    await writeFile(tempPath, content);
  } catch (error) {
    throw new Error(
      `No se pudo escribir el bloqueo temporal ${tempPath}: ${(error as Error).message}. Comprueba los permisos de la carpeta de datos.`,
      { cause: error },
    );
  }
  try {
    await link(tempPath, lockPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw new Error(
      `No se pudo publicar el bloqueo ${lockPath}: ${(error as Error).message}. Comprueba los permisos de la carpeta de datos.`,
      { cause: error },
    );
  } finally {
    await rm(tempPath, { force: true });
  }
}

/** Devuelve al sitio un lock que reclamamos por error; si el destino ya está ocupado lo deja como está. */
// `link` y no `rename`: en Windows `rename` sobrescribe un lock publicado entre medias.
async function restoreLock(stalePath: string, lockPath: string): Promise<void> {
  try {
    await link(stalePath, lockPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'EEXIST') throw error;
  } finally {
    await rm(stalePath, { force: true });
  }
}

/** Crea <dataDir>/app.lock y devuelve el bloqueo. */
export async function acquireAppLock(dataDir: string, holder: string, deps: LockDeps = defaultDeps): Promise<AppLock> {
  await ensureDataDir(dataDir);
  const lockPath = join(dataDir, LOCK_FILE);
  const own = JSON.stringify({ pid: deps.pid, holder, startedAt: deps.now() });

  let attempts = 0;
  for (;;) {
    attempts += 1;
    if (attempts > MAX_ATTEMPTS) {
      throw new Error(
        `No se pudo adquirir el bloqueo de ${dataDir} tras ${MAX_ATTEMPTS} intentos. Cierra los procesos que usen esos datos y reinténtalo.`,
      );
    }

    if (await tryPublish(dataDir, lockPath, deps.pid, own)) break;

    const before = await readLockText(lockPath);
    if (before === null) continue; // El lock desapareció entre el intento y la lectura.
    const info = parseLock(before);
    if (info !== null && deps.isAlive(info.pid)) {
      throw new AppLockedError(info.pid, info.holder);
    }

    // Caducado o corrupto: reclamarlo con un rename a un nombre propio y único.
    const stalePath = join(dataDir, `${LOCK_FILE}.stale.${deps.pid}.${randomSuffix()}`);
    try {
      await rename(lockPath, stalePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; // Otro proceso se adelantó.
      throw new Error(
        `No se pudo reclamar el bloqueo caducado ${lockPath}: ${(error as Error).message}. Comprueba los permisos de la carpeta de datos.`,
        { cause: error },
      );
    }
    const after = await readLockText(stalePath);
    if (sameLock(before, after)) {
      await rm(stalePath, { force: true });
      continue;
    }
    // Entre la lectura y el rename otro proceso puso un lock distinto: no lo borramos.
    await restoreLock(stalePath, lockPath);
  }

  let released = false;

  const removeOwn = (): void => {
    try {
      const info = parseLock(readFileSync(lockPath, 'utf8'));
      if (info !== null && info.pid === deps.pid) unlinkSync(lockPath);
    } catch {
      // Sin fichero legible no hay nada que borrar.
    }
  };

  process.on('exit', removeOwn);

  return {
    async release(): Promise<void> {
      if (released) return;
      released = true;
      process.off('exit', removeOwn);
      const info = await readLock(lockPath);
      if (info !== null && info.pid === deps.pid) await rm(lockPath, { force: true });
    },
  };
}
