// Operaciones de usuario sobre el vault: crear, renombrar, mover, borrar, duplicar e importar.
// Cada una valida, escribe y avisa al motor con host.notifyLocalChange.

import { pathKey, splitPath } from '@codice/core';
import type { VaultHost } from '../platform.ts';
import { VaultConfig } from './config.ts';
import { InvalidNameError, validateName } from './names.ts';
import type { FolderConfig } from './tree.ts';
import { t } from '../i18n/index.ts';

const DEFAULT_NOTE_NAME = 'Sin título'; // sin traducir
const ATTACHMENTS_FOLDER = 'Adjuntos';

/** Operaciones de usuario sobre el vault. */
export class VaultOps {
  private readonly host: VaultHost;
  private readonly config: VaultConfig;

  constructor(host: VaultHost, config: VaultConfig) {
    this.host = host;
    this.config = config;
  }

  /** Crea `<folder>/<nombre libre>.md` vacía («Sin título», «Sin título 1»…). Devuelve la ruta. */
  async createNote(folder: string, baseName?: string): Promise<string> {
    const base = baseName ?? DEFAULT_NOTE_NAME;
    const invalid = validateName(base, new Set(), 'note');
    if (invalid !== null) throw new InvalidNameError(invalid);
    const name = await this.freeName(folder, base, 'md');
    const path = folder === '' ? name : `${folder}/${name}`;
    await this.host.write(path, new Uint8Array());
    this.host.notifyLocalChange(path);
    return path;
  }

  /** Registra la carpeta en folders.json (no hay carpetas vacías en disco). */
  async createFolder(parent: string, name: string): Promise<string> {
    if (hasHiddenSegment(parent)) {
      throw new InvalidNameError(t('No se puede usar una carpeta oculta (empieza por punto) como destino. Elige otra.'));
    }
    if (name.startsWith('.')) {
      throw new InvalidNameError(t('El nombre no puede empezar por punto. Quítalo y vuelve a intentarlo.'));
    }
    const { paths } = await this.directChildren(parent);
    const invalid = validateName(name, new Set(paths), 'folder');
    if (invalid !== null) throw new InvalidNameError(invalid);
    const path = parent === '' ? name : `${parent}/${name}`;
    await this.config.updateFolders((data) => {
      if (!data.folders.includes(path)) data.folders.push(path);
    });
    this.host.notifyLocalChange(path);
    return path;
  }

  /** Renombra fichero o carpeta (`newName` sin ruta; a un .md se le añade `.md` si falta). Mueve también icono y entradas de folders.json. */
  async rename(path: string, newName: string): Promise<string> {
    const { dir, ext } = splitPath(path);
    const folder = await this.isFolder(path);
    const finalName = !folder && ext === 'md' && splitPath(newName).ext !== 'md' ? `${newName}.md` : newName;

    const { paths } = await this.directChildren(dir);
    const siblings = new Set(paths.filter((sibling) => pathKey(sibling) !== pathKey(path)));
    const invalid = validateName(finalName, siblings, folder ? 'folder' : 'note');
    if (invalid !== null) throw new InvalidNameError(invalid);

    const newPath = dir === '' ? finalName : `${dir}/${finalName}`;
    if (folder) {
      await this.relocateFolder(path, newPath);
      await this.updateFolderConfig(path, newPath);
    } else {
      await this.host.move(path, newPath);
      this.host.notifyLocalChange(newPath);
    }
    return newPath;
  }

  /** Mueve fichero o carpeta a `targetFolder` ('' = raíz). */
  async move(path: string, targetFolder: string): Promise<string> {
    if (hasHiddenSegment(targetFolder)) {
      throw new InvalidNameError(t('No se puede usar una carpeta oculta (empieza por punto) como destino. Elige otra.'));
    }
    const name = splitPath(path).name;
    const folder = await this.isFolder(path);

    if (folder) {
      const pathK = pathKey(path);
      const targetK = pathKey(targetFolder);
      if (targetK === pathK || targetK.startsWith(`${pathK}/`)) {
        throw new InvalidNameError(t('No se puede mover «{path}» dentro de sí misma. Elige otra carpeta.', { path }));
      }
    }

    const { paths } = await this.directChildren(targetFolder);
    const siblings = new Set(paths.filter((sibling) => pathKey(sibling) !== pathKey(path)));
    const invalid = validateName(name, siblings, folder ? 'folder' : 'note');
    if (invalid !== null) throw new InvalidNameError(invalid);

    const newPath = targetFolder === '' ? name : `${targetFolder}/${name}`;
    if (newPath === path) return path;

    if (folder) {
      await this.relocateFolder(path, newPath);
      await this.updateFolderConfig(path, newPath);
    } else {
      await this.host.move(path, newPath);
      this.host.notifyLocalChange(newPath);
    }
    return newPath;
  }

  /** Fichero o carpeta (recursivo) a `.trash/`; quita su icono y su entrada de folders.json. */
  async trash(path: string): Promise<void> {
    if (await this.isFolder(path)) {
      await this.trashFolder(path);
      return;
    }
    await this.host.trash(path);
    this.host.notifyLocalChange(path);
  }

  /** Copia `<nombre> 1.<ext>` junto al original. */
  async duplicate(path: string): Promise<string> {
    if (await this.isFolder(path)) {
      throw new Error(t('No se puede duplicar la carpeta «{path}»: elige una nota o un fichero.', { path }));
    }
    const data = await this.host.read(path);
    const { dir, name, ext } = splitPath(path);
    const base = ext === '' ? name : name.slice(0, name.length - ext.length - 1);
    const copyName = await this.freeName(dir, base, ext);
    const copyPath = dir === '' ? copyName : `${dir}/${copyName}`;
    await this.host.write(copyPath, data);
    this.host.notifyLocalChange(copyPath);
    return copyPath;
  }

  /** Guarda un adjunto importado en `Adjuntos/` si existe esa carpeta raíz, si no junto a la nota; nombre libre. */
  async importAttachment(notePath: string, file: { name: string; data: Uint8Array }): Promise<string> {
    const invalid = validateName(file.name, new Set(), 'note');
    if (invalid !== null) throw new InvalidNameError(invalid);
    const folder = (await this.isFolder(ATTACHMENTS_FOLDER)) ? ATTACHMENTS_FOLDER : splitPath(notePath).dir;
    const { name, ext } = splitPath(file.name);
    const base = ext === '' ? name : name.slice(0, name.length - ext.length - 1);
    const fileName = await this.freeName(folder, base, ext);
    const path = folder === '' ? fileName : `${folder}/${fileName}`;
    await this.host.write(path, file.data);
    this.host.notifyLocalChange(path);
    return path;
  }

  /** Mueve todos los ficheros de `oldPath/` a `newPath/`; si uno falla, lo dice con cuántos se movieron. */
  private async relocateFolder(oldPath: string, newPath: string): Promise<void> {
    const prefix = `${oldPath}/`;
    const files = await this.host.list();
    const moves: { from: string; to: string }[] = [];
    for (const candidate of files.keys()) {
      if (candidate.startsWith(prefix)) {
        moves.push({ from: candidate, to: `${newPath}/${candidate.slice(prefix.length)}` });
      }
    }
    let done = 0;
    for (const move of moves) {
      try {
        await this.host.move(move.from, move.to);
      } catch (error) {
        throw partialMoveError(move.from, move.to, done, moves.length, error);
      }
      done += 1;
      this.host.notifyLocalChange(move.to);
    }
  }

  /** Manda los ficheros de una carpeta a `.trash/`; mismo fallo parcial que relocateFolder y avisa solo de ficheros. */
  private async trashFolder(path: string): Promise<void> {
    const prefix = `${path}/`;
    const files = await this.host.list();
    const targets = [...files.keys()].filter((candidate) => candidate.startsWith(prefix));
    let done = 0;
    for (const candidate of targets) {
      try {
        await this.host.trash(candidate);
      } catch (error) {
        throw partialMoveError(candidate, null, done, targets.length, error);
      }
      done += 1;
      this.host.notifyLocalChange(candidate);
    }
    await this.config.updateFolders((data) => {
      data.folders = data.folders.filter((entry) => entry !== path && !entry.startsWith(prefix));
      delete data.icons[path];
    });
  }

  /** Reescribe `folders` e `icons` al renombrar o mover una carpeta. */
  private async updateFolderConfig(oldPath: string, newPath: string): Promise<void> {
    const prefix = `${oldPath}/`;
    await this.config.updateFolders((data: FolderConfig) => {
      data.folders = data.folders.map((entry) => {
        if (entry === oldPath) return newPath;
        if (entry.startsWith(prefix)) return `${newPath}/${entry.slice(prefix.length)}`;
        return entry;
      });
      const icons: Record<string, string> = {};
      for (const [key, value] of Object.entries(data.icons)) {
        if (key !== oldPath) {
          icons[key] = value;
        } else if (!newPath.includes('/')) {
          icons[newPath] = value;
        }
      }
      data.icons = icons;
    });
  }

  /** true si `path` es una carpeta (tiene ficheros dentro o está registrada en folders.json). */
  private async isFolder(path: string): Promise<boolean> {
    const prefix = `${path}/`;
    const files = await this.host.list();
    for (const candidate of files.keys()) {
      if (candidate.startsWith(prefix)) return true;
    }
    const config = await this.config.loadFolders();
    return config.folders.some((entry) => entry === path || entry.startsWith(prefix));
  }

  /** Hijos directos de `folder`: claves normalizadas y rutas completas. */
  private async directChildren(folder: string): Promise<{ names: Set<string>; paths: string[] }> {
    const prefix = folder === '' ? '' : `${folder}/`;
    const names = new Set<string>();
    const paths: string[] = [];

    const files = await this.host.list();
    for (const path of files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest === '' || rest.includes('/')) continue;
      names.add(pathKey(rest));
      paths.push(path);
    }

    const config = await this.config.loadFolders();
    for (const entry of config.folders) {
      if (folder !== '' && !entry.startsWith(prefix)) continue;
      const rest = folder === '' ? entry : entry.slice(prefix.length);
      if (rest === '' || rest.includes('/')) continue;
      if (!names.has(pathKey(rest))) {
        names.add(pathKey(rest));
        paths.push(entry);
      }
    }
    return { names, paths };
  }

  /** Primer nombre libre en `folder` con la forma `base`, `base 1`, `base 2`… y la extensión dada. */
  private async freeName(folder: string, base: string, ext: string): Promise<string> {
    const { names } = await this.directChildren(folder);
    const compose = (n: number): string => {
      const suffix = n === 0 ? '' : ` ${n}`;
      return ext === '' ? `${base}${suffix}` : `${base}${suffix}.${ext}`;
    };
    let n = 0;
    while (names.has(pathKey(compose(n)))) n += 1;
    return compose(n);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Mensaje de fallo parcial compartido por relocateFolder y trashFolder. */
function partialMoveError(from: string, to: string | null, done: number, total: number, error: unknown): Error {
  const detail = errorMessage(error);
  return new Error(
    to === null
      ? t(
          'No se ha podido mover «{from}» a la papelera: {detail}. Se movieron {done} de {total} ficheros; el resto queda como estaba.',
          { from, detail, done, total },
        )
      : t(
          'No se ha podido mover «{from}» a «{to}»: {detail}. Se movieron {done} de {total} ficheros; el resto queda como estaba.',
          { from, to, detail, done, total },
        ),
  );
}

/** true si algún segmento de la ruta empieza por punto (carpetas ocultas como `.trash` o `.codice`). */
function hasHiddenSegment(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}
