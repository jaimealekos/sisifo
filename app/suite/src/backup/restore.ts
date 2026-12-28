// Preparar la restauración: validar la copia y extraerla junto a los datos, sin tocarlos.
// El cambio de carpetas lo hace `apply.ts` en el siguiente arranque.

import { createWriteStream, existsSync } from 'node:fs';
import { lstat, mkdir, rename, rm, rmdir, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import type { Entry, ZipFile } from 'yauzl';
import { t } from '../i18n/index.ts';
import type { RestorePreview } from '../suite-preload.ts';
import type { FolderMove } from '../suite-contract.ts';
import { BackupError } from './collect.ts';
import { isExcluded, isSyncIndex } from './exclusions.ts';
import { dateStamp, isInside, PREVIOUS_INFIX, READY_MARKER, STAGING_SUFFIX, SUITE_DIR, TARGETS_FILE, ZIP_DATA, ZIP_FOLDERS } from './layout.ts';
import { eachEntry, entryParts, invalid, readZip } from './read-zip.ts';
import type { TargetsRecord } from './layout.ts';
import type { ZipContents } from './read-zip.ts';

/** Carpeta, dentro de Documentos, para las carpetas cuya ruta original no se puede crear. */
const FALLBACK_DIR = 'Sísifo'; // sin traducir

export interface InspectEnvironment {
  dataRoot: string;
  now(): number;
  /** Bytes libres en el volumen de `path`, que existe. */
  freeSpace(path: string): Promise<number>;
}

export interface RestoreEnvironment extends InspectEnvironment {
  documentsDir: string;
  /**
   * Para las apps, ya sin vuelta atrás; lanza si alguna no para. Con Codice en marcha, colocar sus
   * notas le haría sincronizarlas con el índice de antes y borrar las que falten en el servidor.
   */
  stopApps(): Promise<void>;
  /** Cambia en los ajustes de `appDataDir` las carpetas movidas (`relocateFolders` de la app). */
  relocate(app: string, appDataDir: string, moves: readonly FolderMove[]): Promise<void>;
}

function existingAncestor(path: string): string {
  let current = resolve(path);
  while (!existsSync(current) && dirname(current) !== current) current = dirname(current);
  return current;
}

async function assertSpace(contents: ZipContents, env: InspectEnvironment): Promise<void> {
  const needed = new Map<string, { path: string; bytes: number }>();
  for (const item of contents.items) {
    let destination = dirname(resolve(env.dataRoot));
    if (item.parts[0] === ZIP_FOLDERS) {
      const entry = `${ZIP_FOLDERS}/${item.parts[1]}`;
      destination = contents.manifest.folders.find((folder) => folder.entry === entry)?.path ?? destination;
    }
    let path = existingAncestor(destination);
    // Unidad que no existe aquí: irá a Documentos, en el volumen de los datos como aproximación.
    if (!existsSync(path)) path = existingAncestor(env.dataRoot);
    const volume = parse(path).root.toLowerCase();
    const total = needed.get(volume) ?? { path, bytes: 0 };
    total.bytes += item.size;
    needed.set(volume, total);
  }
  for (const { path, bytes } of needed.values()) {
    if ((await env.freeSpace(path)) < bytes) {
      throw new BackupError(t('No hay espacio libre suficiente en {folder}.', { folder: parse(path).root }));
    }
  }
}

function previousDir(dataRoot: string, time: number): string {
  const base = `${resolve(dataRoot)}${PREVIOUS_INFIX}${dateStamp(time)}`;
  let candidate = base;
  for (let n = 2; existsSync(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}

/** Valida la copia sin escribir nada. Lanza `BackupError` con el mensaje listo para mostrar. */
export async function inspectBackup(file: string, env: InspectEnvironment): Promise<RestorePreview> {
  const contents = await readZip(file);
  await assertSpace(contents, env);
  const { manifest } = contents;
  return {
    file,
    createdAt: manifest.createdAt,
    suiteVersion: manifest.suiteVersion,
    appNames: manifest.apps,
    folders: [...new Set(manifest.folders.map((folder) => folder.path))],
    includesSecrets: manifest.includesSecrets,
    previousDataDir: previousDir(env.dataRoot, env.now()),
  };
}

interface Target {
  /** Ruta que tenía la carpeta al copiarla. */
  original: string;
  /** Carpeta creada aquí, al lado del destino: nadie más la usa y se puede borrar entera. */
  staging: string;
  /** Ruta deseada; la definitiva puede llevar «(copia …)» si la deseada está ocupada. */
  wanted: string;
  /** Ruta definitiva, ya con el contenido completo; null mientras se extrae. */
  final: string | null;
}

const errorCode = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? '';

/**
 * Crea una carpeta nueva junto a `wanted` para extraer en ella. null si no se puede. `mkdir` sin
 * `recursive` falla si ya existe: así nunca se toma por propia una carpeta de otro.
 */
async function openTarget(wanted: string): Promise<Omit<Target, 'original'> | null> {
  if (!isAbsolute(wanted) || basename(wanted) === '') return null;
  const path = resolve(wanted);
  try {
    await mkdir(dirname(path), { recursive: true });
    for (let n = 1; ; n++) {
      const staging = `${path}${STAGING_SUFFIX}${n === 1 ? '' : `-${n}`}`;
      try {
        await mkdir(staging);
        return { staging, wanted: path, final: null };
      } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error;
      }
    }
  } catch {
    return null; // unidad que no existe en este equipo, sin permiso…
  }
}

async function folderTarget(original: string, env: RestoreEnvironment): Promise<Target> {
  // Dentro de los datos de ahora acabaría apartada junto con ellos.
  const direct = isInside(env.dataRoot, original) ? null : await openTarget(original);
  if (direct !== null) return { ...direct, original };
  const name = basename(original) || 'carpeta';
  const fallback = await openTarget(join(env.documentsDir, FALLBACK_DIR, name));
  if (fallback === null) throw new BackupError(t('No se pudo crear una carpeta para {folder}.', { folder: original }));
  return { ...fallback, original };
}

/** true si `path` queda libre: no existe o era una carpeta vacía. Nunca borra contenido. */
async function vacate(path: string): Promise<boolean> {
  try {
    // `rmdir` no basta en Windows: con un fichero da ENOENT, y de una unión borra el enlace.
    if (!(await lstat(path)).isDirectory()) return false;
    await rmdir(path); // solo borra carpetas vacías
    return true;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return true;
    if (['ENOTEMPTY', 'EEXIST', 'ENOTDIR'].includes(errorCode(error))) return false;
    // En Windows, un fichero o una carpeta en uso dan otros errores: se da por ocupada.
    if (existsSync(path)) return false;
    throw error;
  }
}

/** Pone lo extraído en su ruta, o a su lado si tiene contenido. */
async function settle(target: Target, stamp: string, claimed: Set<string>): Promise<void> {
  for (let n = 0; ; n++) {
    const suffix = n === 0 ? '' : ` (copia ${stamp}${n === 1 ? '' : ` ${n}`})`;
    const candidate = target.wanted + suffix;
    if (claimed.has(candidate.toLowerCase()) || !(await vacate(candidate))) continue;
    // Si ha aparecido algo entre medias, Windows rechaza el cambio de nombre y se deshace todo.
    await rename(target.staging, candidate);
    target.final = candidate;
    claimed.add(candidate.toLowerCase());
    return;
  }
}

/**
 * Apunta en la extracción las carpetas creadas: las provisionales, para borrarlas si un corte la
 * deja a medias; las ya colocadas, para nombrarlas si al final no se restaura.
 */
async function recordTargets(staging: string, targets: Iterable<Target>): Promise<void> {
  const all = [...targets];
  const record: TargetsRecord = {
    provisional: all.filter((target) => target.final === null).map((target) => target.staging),
    placed: all.flatMap(({ final, original }) => (final === null || final === resolve(original) ? [] : [final])),
    original: all.flatMap(({ final, original }) => (final === resolve(original) ? [final] : [])),
  };
  await writeFile(join(staging, TARGETS_FILE), JSON.stringify(record), { flush: true });
}

async function discard(staging: string, targets: readonly Target[]): Promise<void> {
  for (const target of targets) {
    // Lo ya colocado vuelve a su nombre provisional: solo se borran carpetas creadas aquí.
    if (target.final !== null) await rename(target.final, target.staging);
    await rm(target.staging, { recursive: true, force: true });
  }
  await removeStaging(staging);
}

/** La marca se quita primero: un borrado cortado no puede dejar por buena una extracción incompleta. */
async function removeStaging(staging: string): Promise<void> {
  await rm(join(staging, READY_MARKER), { recursive: true, force: true });
  await rm(staging, { recursive: true, force: true });
}

/** Escribe la entrada en disco y comprueba su suma: `yauzl` no la mira. */
async function extract(entry: Entry, zip: ZipFile, path: string): Promise<void> {
  let sum = 0;
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      sum = crc32(chunk, sum);
      done(null, chunk);
    },
  });
  await mkdir(dirname(path), { recursive: true });
  await pipeline(await zip.openReadStreamPromise(entry), check, createWriteStream(path, { flags: 'wx', flush: true }));
  if (sum !== entry.crc32) throw invalid(entry.fileName);
  const mtime = entry.getLastModDate();
  await utimes(path, mtime, mtime);
}

/**
 * Extrae la copia validada a `<datos>.restaurando` y cada carpeta de trabajo a `<ruta>.restaurando`;
 * con todo extraído y comprobado, pone las carpetas en su sitio y deja la marca `listo`: después hay
 * que reiniciar. Si falla, deshace lo escrito y lanza `BackupError`.
 */
export async function prepareRestore(preview: RestorePreview, env: RestoreEnvironment): Promise<void> {
  const contents = await readZip(preview.file);
  await assertSpace(contents, env);
  const dataRoot = resolve(env.dataRoot);
  const staging = `${dataRoot}${STAGING_SUFFIX}`;
  const targets = new Map<string, Target>();
  try {
    await removeStaging(staging);
    await mkdir(staging, { recursive: true });
    const { folders, includesSecrets } = contents.manifest;
    for (const folder of folders) {
      const [top, index] = folder.entry.split('/');
      if (top !== ZIP_FOLDERS || folder.entry !== `${top}/${index}` || targets.has(folder.entry)) continue;
      targets.set(folder.entry, await folderTarget(folder.path, env));
      await recordTargets(staging, targets.values());
    }

    const place = (parts: readonly string[]): string => {
      if (parts[0] === ZIP_DATA) return join(staging, ...parts.slice(1));
      const target = targets.get(`${parts[0]}/${parts[1]}`);
      if (target === undefined) throw invalid(parts.join('/'));
      return join(target.final ?? target.staging, ...parts.slice(2));
    };

    await eachEntry(preview.file, async (entry, zip) => {
      const parts = entryParts(entry.fileName);
      if (parts === null) return; // el manifiesto; `readZip` ya ha rechazado lo demás
      const [top, ...rest] = parts;
      // El navegador de otro equipo no entra en los datos.
      const appLevel = rest.length === 2 || rest[0]?.toLowerCase() === SUITE_DIR.toLowerCase();
      if (top === ZIP_DATA && appLevel && isExcluded(rest.slice(0, 2), includesSecrets)) return;
      if (isSyncIndex(parts)) return;
      const path = place(parts);
      if (entry.fileName.endsWith('/')) {
        await mkdir(path, { recursive: true });
        return;
      }
      await extract(entry, zip, path);
    });

    await env.stopApps();
    const claimed = new Set<string>();
    for (const target of targets.values()) {
      await settle(target, dateStamp(env.now()), claimed);
      await recordTargets(staging, targets.values());
    }

    const moves = new Map<string, FolderMove[]>();
    for (const folder of folders) {
      const parts = folder.entry.split('/');
      const to = parts[0] === ZIP_DATA ? join(dataRoot, ...parts.slice(1)) : place(parts);
      if (to === folder.path) continue;
      const list = moves.get(folder.app) ?? [];
      list.push({ from: folder.path, to });
      moves.set(folder.app, list);
    }
    for (const [app, list] of moves) await env.relocate(app, join(staging, app), list);

    const marker = join(staging, READY_MARKER);
    // Otra vez aquí: desde que se eligió la copia puede haberse ocupado ese nombre.
    await writeFile(`${marker}.tmp`, basename(previousDir(dataRoot, env.now())), { flush: true });
    await rename(`${marker}.tmp`, marker);
  } catch (error) {
    await discard(staging, [...targets.values()]).catch((failure: unknown) => {
      // Prevalece la causa; lo que quede con nombre provisional no lo usa ninguna app.
      console.error('No se pudo borrar entera una restauración fallida:', failure);
    });
    if (error instanceof BackupError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new BackupError(t('No se pudo restaurar la copia: {error}', { error: reason }), { cause: error });
  }
}
