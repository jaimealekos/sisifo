// Lista de lo que entra en la copia: datos y carpetas de trabajo, sin repetir ni anidar.

import { readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
import { t } from '../i18n/index.ts';
import { isExcluded, isSyncIndex } from './exclusions.ts';
import { isInside, PREVIOUS_INFIX, STAGING_SUFFIX, SUITE_DIR, ZIP_DATA, ZIP_FOLDERS } from './layout.ts';
import type { ManifestFolder } from './layout.ts';

export interface WorkFolder {
  /** Carpeta de datos de la app (`Codice`, `To-do`). */
  app: string;
  path: string;
}

export interface SourceItem {
  source: string;
  /** Nombre dentro del ZIP. */
  entry: string;
  directory: boolean;
  /** Carpeta de trabajo que lo contiene; si falla, se comprueba que siga respondiendo. */
  root: string | null;
}

export interface Collection {
  items: SourceItem[];
  folders: ManifestFolder[];
  apps: string[];
  /** Rutas que no se pudieron leer o que son enlaces. */
  skipped: string[];
}

/** Error que para la copia, con mensaje listo para mostrar. */
export class BackupError extends Error {}

/** Lanza si la carpeta de trabajo no se puede listar en `timeoutMs`. */
export async function checkFolder(path: string, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      readdir(path),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
  } catch (error) {
    throw new BackupError(t('La carpeta {folder} no responde: la copia no se ha hecho.', { folder: path }), {
      cause: error,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** true si la carpeta se borró: no está, pero su unidad sí contesta. */
async function isGone(path: string): Promise<boolean> {
  try {
    await stat(path);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    return stat(parse(path).root).then(
      () => true,
      () => false,
    );
  }
}

/** true si es la carpeta de datos, la extracción de una restauración o unos datos anteriores. */
function isDataSibling(dataRoot: string, path: string): boolean {
  if (relative(dirname(dataRoot), dirname(path)) !== '') return false;
  const name = basename(path).toLowerCase();
  const data = basename(dataRoot).toLowerCase();
  return name === data || name === data + STAGING_SUFFIX || name.startsWith(data + PREVIOUS_INFIX);
}

export async function collect(
  dataRoot: string,
  workFolders: readonly WorkFolder[],
  includeSecrets: boolean,
  timeoutMs: number,
): Promise<Collection> {
  const data = resolve(dataRoot);
  const folders: ManifestFolder[] = [];
  const outer: { path: string; entry: string }[] = [];
  const sorted = [...workFolders].map((f) => ({ app: f.app, path: resolve(f.path) })).sort((a, b) => a.path.length - b.path.length);
  const skipped: string[] = [];
  for (const { app, path } of sorted) {
    try {
      await checkFolder(path, timeoutMs);
    } catch (error) {
      if (!(await isGone(path))) throw error;
      skipped.push(path);
      continue;
    }
    let entry: string;
    if (isInside(data, path)) {
      entry = [ZIP_DATA, ...relative(data, path).split(sep)].filter(Boolean).join('/');
    } else {
      let holder = outer.find((root) => isInside(root.path, path));
      if (holder === undefined) {
        holder = { path, entry: `${ZIP_FOLDERS}/${outer.length + 1}` };
        outer.push(holder);
      }
      entry = [holder.entry, ...relative(holder.path, path).split(sep)].filter(Boolean).join('/');
    }
    folders.push({ app, path, entry });
  }

  const items: SourceItem[] = [];
  const inner = folders.filter((folder) => folder.entry.startsWith(`${ZIP_DATA}/`)).map((folder) => folder.path);

  /** Dentro de una carpeta de trabajo propia de una app no se descarta nada. */
  const userContent = (path: string): boolean =>
    inner.some((folder) => relative(data, folder).split(sep).length > 1 && folder !== path && isInside(folder, path));

  async function walk(dir: string, prefix: string, root: string | null, isData: boolean): Promise<void> {
    let children;
    try {
      children = await readdir(dir, { withFileTypes: true });
    } catch {
      if (root !== null) await checkFolder(root, timeoutMs);
      skipped.push(dir);
      return;
    }
    for (const child of children) {
      const source = join(dir, child.name);
      if (isSyncIndex(source.split(sep))) continue;
      if (isData) {
        if (!userContent(source) && isExcluded(relative(data, source).split(sep), includeSecrets)) continue;
      } else if (isDataSibling(data, source)) continue;
      const entry = `${prefix}/${child.name}`;
      if (child.isDirectory()) {
        items.push({ source, entry, directory: true, root });
        await walk(source, entry, root, isData);
      } else if (child.isFile()) {
        items.push({ source, entry, directory: false, root });
      } else {
        skipped.push(source);
      }
    }
  }

  await stat(data);
  await walk(data, ZIP_DATA, null, true);
  for (const root of outer) await walk(root.path, root.entry, root.path, false);

  const apps = (await readdir(data, { withFileTypes: true }))
    .filter((child) => child.isDirectory() && child.name !== SUITE_DIR)
    .map((child) => child.name);
  return { items, folders, apps, skipped };
}
