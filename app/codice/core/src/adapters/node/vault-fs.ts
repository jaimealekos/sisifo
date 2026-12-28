// Implementación de VaultFs sobre el sistema de ficheros de Node (Electron en Windows).

import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat as fsStat,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { FileNotFoundError, InvalidPathError } from '../../errors.ts';
import { checkPath, toVaultPath } from '../../paths/paths.ts';
import { t } from '../../i18n/index.ts';
import type { FileStat, VaultFs } from '../../types.ts';

/**
 * Reintentos del renombrado cuando Windows tiene el fichero abierto (antivirus, indexador
 * o el servidor SMB si el vault está en una unidad de red).
 */
const RENAME_RETRIES = 10;
/** Espera base entre reintentos, en ms; crece de forma lineal (50, 100, … 500: 2,75 s en total). */
const RENAME_RETRY_MS = 50;
/** Sufijo del fichero temporal de la escritura atómica. */
export const TEMP_SUFFIX = '.codice-tmp';
/** Sufijo del nombre temporal para cambios solo de mayúsculas. */
const MOVE_TEMP_SUFFIX = '.codice-tmp-move';
/** Compara por unidades de código: orden determinista de los nombres reales del disco. */
function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Ruta relativa con `/`, sin normalizar a NFC: conserva la forma real del perdedor. */
function toRawVaultPath(relativePath: string): string {
  return relativePath.replace(/\\/g, '/');
}

/** mtime en ms de `fullPath`, o null si desapareció. */
async function mtimeOf(fullPath: string): Promise<number | null> {
  try {
    return Math.floor((await fsStat(fullPath)).mtimeMs);
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return null;
    throw error;
  }
}

/** Agrupa los nombres de un directorio por su forma NFC. */
function groupByNfc<T extends { name: string }>(entries: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const nfc = entry.name.normalize('NFC');
    const group = groups.get(nfc);
    if (group === undefined) groups.set(nfc, [entry]);
    else group.push(entry);
  }
  return groups;
}

/**
 * Ganador de un grupo con la misma forma NFC: el de mtime más reciente; si empatan,
 * el que ya está en NFC; si siguen empatados, el primero por nombre real.
 * `losers` conserva el orden del grupo.
 */
async function pickWinner<T extends { name: string }>(dir: string, group: T[]): Promise<{ winner: T; losers: T[] }> {
  if (group.length === 1) return { winner: group[0]!, losers: [] };
  const scored = await Promise.all(
    group.map(async (entry) => ({ entry, mtime: await mtimeOf(join(dir, entry.name)) })),
  );
  scored.sort((a, b) => {
    const am = a.mtime ?? Number.NEGATIVE_INFINITY;
    const bm = b.mtime ?? Number.NEGATIVE_INFINITY;
    if (am !== bm) return bm - am; // mtime más reciente primero
    const aNfc = a.entry.name === a.entry.name.normalize('NFC');
    const bNfc = b.entry.name === b.entry.name.normalize('NFC');
    if (aNfc !== bNfc) return aNfc ? -1 : 1; // la forma NFC primero
    return compareNames(a.entry.name, b.entry.name);
  });
  return { winner: scored[0]!.entry, losers: scored.slice(1).map((item) => item.entry) };
}

function isErrno(error: unknown, ...codes: string[]): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code !== undefined && codes.includes(code);
}

function toStat(info: { size: number; mtimeMs: number }): FileStat {
  return { size: info.size, mtime: Math.floor(info.mtimeMs) };
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Mensaje para errores del sistema que impiden usar una ruta. */
function pathError(action: 'read' | 'stat', vaultPath: string, error: unknown): Error {
  const code = (error as NodeJS.ErrnoException).code ?? t('error del sistema');
  const message =
    action === 'stat'
      ? t('No se pudo leer la información de «{path}»: {code}. Revisa que la ruta sea un fichero.', { path: vaultPath, code })
      : t('No se pudo leer «{path}»: {code}. Revisa que la ruta sea un fichero.', { path: vaultPath, code });
  return new Error(message, { cause: error });
}

/**
 * Renombra `tmp` a `target` reintentando EPERM/EBUSY (fichero abierto en Windows).
 * `renameFn` se inyecta para poder probar el reintento sin tocar el disco.
 */
export async function retryRename(
  renameFn: (from: string, to: string) => Promise<void>,
  tmp: string,
  target: string,
  displayPath: string,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await renameFn(tmp, target);
      return;
    } catch (error) {
      if (!isErrno(error, 'EPERM', 'EBUSY')) throw error;
      if (attempt >= RENAME_RETRIES) {
        throw new Error(
          t('No se pudo escribir «{path}»: otro programa tiene el fichero abierto. Ciérralo y vuelve a intentarlo.', {
            path: displayPath,
          }),
          { cause: error },
        );
      }
      await delay(RENAME_RETRY_MS * (attempt + 1));
    }
  }
}

export class NodeVaultFs implements VaultFs {
  private readonly root: string;

  /**
   * Caché de nombres reales por directorio: ruta absoluta → (forma NFC → nombre del disco).
   * Se invalida al escribir, mover o borrar en ese directorio y al empezar cada `list()`.
   */
  private readonly nameCache = new Map<string, Map<string, string>>();

  /** Colisiones de forma NFC detectadas en el último `list()` (perdedoras), por ruta real. */
  private invalid: { path: string; reason: string }[] = [];

  /** Escrituras en curso por ruta del sistema: dos sobre el mismo fichero nunca se solapan. */
  private readonly writeQueues = new Map<string, Promise<void>>();

  /** `root`: ruta absoluta de la carpeta del vault. */
  constructor(root: string) {
    this.root = resolve(root);
  }

  /** Borra de la caché `dir` y sus descendientes (por si el árbol cambió). */
  private invalidateDir(dir: string): void {
    for (const key of [...this.nameCache.keys()]) {
      if (key === dir || key.startsWith(dir + sep)) this.nameCache.delete(key);
    }
  }

  /**
   * Nombres reales de `dir` indexados por su forma NFC, leyendo el disco la primera vez.
   * Si dos nombres comparten forma NFC gana el primero por orden de nombre real.
   * No se cachea el ENOENT: la carpeta puede crearse después.
   */
  private async loadNames(dir: string): Promise<Map<string, string>> {
    const cached = this.nameCache.get(dir);
    if (cached !== undefined) return cached;
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      // El directorio no existe todavía (por ejemplo, al crear rutas nuevas): no se cachea.
      if (isErrno(error, 'ENOENT', 'ENOTDIR')) return new Map();
      throw error;
    }
    const names = new Map<string, string>();
    const sorted = [...dirents].sort((a, b) => compareNames(a.name, b.name));
    for (const [nfc, group] of groupByNfc(sorted)) {
      const { winner } = await pickWinner(dir, group);
      names.set(nfc, winner.name);
    }
    this.nameCache.set(dir, names);
    return names;
  }

  /** Nombre real del disco en `dir` para un segmento en su forma NFC (el mismo si no existe). */
  private async resolveSegment(dir: string, segment: string): Promise<string> {
    const nfc = segment.normalize('NFC');
    const names = await this.loadNames(dir);
    return names.get(nfc) ?? nfc;
  }

  /**
   * Ruta de vault → ruta del sistema; lanza InvalidPathError si queda fuera de la raíz.
   * Resuelve cada segmento contra el disco para encontrar el nombre real, que puede estar
   * en NFD (nombres que vienen de macOS) aunque la ruta pedida esté en NFC.
   * El chequeo es léxico (resolve/relative, sin realpath): un enlace simbólico de carpeta
   * dentro del vault no se sigue al listar ni puede escapar del root por esta vía.
   */
  private async toSystemPath(vaultPath: string): Promise<string> {
    const failure = checkPath(vaultPath);
    if (failure !== null) throw new InvalidPathError(vaultPath, failure.detail);
    let target = this.root;
    for (const segment of vaultPath.split('/')) {
      target = join(target, await this.resolveSegment(target, segment));
    }
    const rel = relative(this.root, target);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new InvalidPathError(vaultPath, t('la ruta queda fuera de la carpeta del vault'));
    }
    return target;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const info = await fsStat(this.root);
      if (!info.isDirectory()) return false;
      await readdir(this.root);
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<Map<string, FileStat>> {
    this.nameCache.clear();
    this.invalid = [];
    const result = new Map<string, FileStat>();
    const walk = async (dir: string): Promise<void> => {
      const dirents = (await readdir(dir, { withFileTypes: true })).sort((a, b) => compareNames(a.name, b.name));
      const names = new Map<string, string>();
      const winners: typeof dirents = [];
      for (const [nfc, group] of groupByNfc(dirents)) {
        const { winner, losers } = await pickWinner(dir, group);
        names.set(nfc, winner.name);
        winners.push(winner);
        for (const loser of losers) {
          // Misma forma NFC que el ganador: ruta inválida con su forma real, visible para la interfaz.
          const full = join(dir, loser.name);
          this.invalid.push({
            path: toRawVaultPath(relative(this.root, full)),
            reason: t('hay otro fichero con el mismo nombre escrito de otra forma'),
          });
        }
      }
      this.nameCache.set(dir, names);
      for (const dirent of winners) {
        const full = join(dir, dirent.name);
        if (dirent.isDirectory()) {
          await walk(full);
        } else if (dirent.isFile()) {
          let info;
          try {
            info = await fsStat(full);
          } catch (error) {
            // El fichero desapareció entre readdir y stat: se salta.
            if (isErrno(error, 'ENOENT')) continue;
            throw error;
          }
          const vaultPath = toVaultPath(relative(this.root, full));
          result.set(vaultPath, toStat(info));
        }
      }
    };
    await walk(this.root);
    return result;
  }

  /** Rutas descartadas en el último `list()` (por ejemplo, colisiones NFC). */
  async invalidPaths(): Promise<{ path: string; reason: string }[]> {
    return this.invalid.map((item) => ({ ...item }));
  }

  async stat(vaultPath: string): Promise<FileStat | null> {
    const target = await this.toSystemPath(vaultPath);
    try {
      return toStat(await fsStat(target));
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return null;
      if (isErrno(error, 'EISDIR', 'ENOTDIR')) {
        throw pathError('stat', vaultPath, error);
      }
      throw error;
    }
  }

  async read(vaultPath: string): Promise<Uint8Array> {
    const target = await this.toSystemPath(vaultPath);
    try {
      return new Uint8Array(await readFile(target));
    } catch (error) {
      if (isErrno(error, 'ENOENT')) throw new FileNotFoundError(vaultPath);
      if (isErrno(error, 'EISDIR', 'ENOTDIR')) throw pathError('read', vaultPath, error);
      throw error;
    }
  }

  async write(vaultPath: string, data: Uint8Array): Promise<FileStat> {
    const target = await this.toSystemPath(vaultPath);
    return this.enqueueWrite(target, () => this.writeAtomic(target, vaultPath, data));
  }

  /** Ejecuta `task` cuando acaben las escrituras pendientes de `target`. */
  private async enqueueWrite<T>(target: string, task: () => Promise<T>): Promise<T> {
    const run = (this.writeQueues.get(target) ?? Promise.resolve()).then(task);
    const tail = run.then(
      () => {},
      () => {},
    );
    this.writeQueues.set(target, tail);
    try {
      return await run;
    } finally {
      if (this.writeQueues.get(target) === tail) this.writeQueues.delete(target);
    }
  }

  private async writeAtomic(target: string, vaultPath: string, data: Uint8Array): Promise<FileStat> {
    await mkdir(dirname(target), { recursive: true });
    this.invalidateDir(dirname(target));
    const tmp = target + TEMP_SUFFIX;
    try {
      const handle = await open(tmp, 'w');
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await retryRename(rename, tmp, target, vaultPath);
    } catch (error) {
      await this.removeTmp(tmp);
      throw error;
    }
    this.invalidateDir(dirname(target));
    return toStat(await fsStat(target));
  }

  /** Borra el temporal de escritura; el resto de errores no se silencian. */
  private async removeTmp(tmp: string): Promise<void> {
    try {
      await rm(tmp, { force: true });
    } catch (error) {
      if (!isErrno(error, 'ENOENT', 'ENOTDIR')) throw error;
    }
  }

  async move(from: string, to: string): Promise<FileStat> {
    const source = await this.toSystemPath(from);
    const target = await this.toSystemPath(to);
    try {
      await fsStat(source);
    } catch (error) {
      if (isErrno(error, 'ENOENT')) throw new FileNotFoundError(from);
      throw error;
    }
    await mkdir(dirname(target), { recursive: true });
    this.invalidateDir(dirname(target));
    const caseOnly =
      dirname(source) === dirname(target) &&
      basename(source).toLowerCase() === basename(target).toLowerCase() &&
      source !== target;
    if (caseOnly) {
      // Windows considera la misma ruta: pasa por un nombre temporal intermedio.
      const tmp = join(dirname(target), basename(target) + MOVE_TEMP_SUFFIX);
      await rename(source, tmp);
      await rename(tmp, target);
    } else {
      await rename(source, target);
    }
    this.invalidateDir(dirname(source));
    this.invalidateDir(dirname(target));
    await this.removeEmptyDirs(dirname(source));
    return toStat(await fsStat(target));
  }

  /** Borra las carpetas vacías que quedan desde `start` hasta la raíz (sin borrar la raíz). */
  private async removeEmptyDirs(start: string): Promise<void> {
    let dir = start;
    while (dir !== this.root && dir.startsWith(this.root + sep)) {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if (isErrno(error, 'ENOENT', 'ENOTDIR')) return;
        throw error;
      }
      if (names.length > 0) return;
      try {
        await rmdir(dir);
      } catch (error) {
        if (isErrno(error, 'ENOENT', 'ENOTEMPTY')) return;
        throw error;
      }
      this.nameCache.delete(dir);
      dir = dirname(dir);
    }
  }

  async trash(vaultPath: string): Promise<void> {
    const source = await this.toSystemPath(vaultPath);
    try {
      await fsStat(source);
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return;
      throw error;
    }
    const destination = '.trash/' + vaultPath;
    const destinationPath = await this.toSystemPath(destination);
    await rm(destinationPath, { recursive: true, force: true });
    this.invalidateDir(dirname(destinationPath));
    await this.move(vaultPath, destination);
  }
}
