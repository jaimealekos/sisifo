// Lectura y validación del ZIP de una copia. No escribe nada.

import { buffer } from 'node:stream/consumers';
import { isAbsolute } from 'node:path';
import { openPromise } from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import { t } from '../i18n/index.ts';
import { BackupError } from './collect.ts';
import { FORMAT_VERSION, MANIFEST_NAME, READY_MARKER, ZIP_DATA, ZIP_FOLDERS } from './layout.ts';
import type { Manifest, ManifestFolder } from './layout.ts';

/** Bits de tipo del modo Unix, en la mitad alta de los atributos externos. */
const UNIX_TYPE_MASK = 0o170000;
const UNIX_SYMLINK = 0o120000;

export interface ZipItem {
  /** Partes del nombre dentro del ZIP. */
  parts: string[];
  directory: boolean;
  size: number;
}

export interface ZipContents {
  manifest: Manifest;
  items: ZipItem[];
}

/** Un nombre de fichero o carpeta que no sale de su sitio al escribirlo en Windows. */
function safeSegment(segment: string): boolean {
  return segment !== '' && !/^[. ]+$/.test(segment) && !/[\\/:\0]/.test(segment);
}

/** Partes de un nombre del ZIP, o null si no es de los que hace Sísifo. */
export function entryParts(name: string): string[] | null {
  const parts = name.replace(/\/$/, '').split('/');
  if (!parts.every(safeSegment)) return null;
  if (parts[0] === ZIP_DATA) {
    // `listo` y lo que empieza así es de la propia restauración (Windows no distingue mayúsculas).
    return parts[1]?.toLowerCase().startsWith(READY_MARKER) ? null : parts;
  }
  return parts[0] === ZIP_FOLDERS && /^\d+$/.test(parts[1] ?? '') ? parts : null;
}

function isFolder(value: unknown): value is ManifestFolder {
  const folder = value as Partial<ManifestFolder> | null;
  return (
    typeof folder?.path === 'string' &&
    isAbsolute(folder.path) &&
    typeof folder.app === 'string' &&
    safeSegment(folder.app) &&
    typeof folder.entry === 'string' &&
    (folder.entry === ZIP_DATA || entryParts(folder.entry) !== null)
  );
}

export function invalid(detail: string): BackupError {
  return new BackupError(t('El fichero no es una copia de Sísifo válida: {detail}', { detail }));
}

function parseManifest(text: string): Manifest {
  const value = JSON.parse(text) as Partial<Manifest> | null;
  if (typeof value?.format !== 'number') throw invalid(MANIFEST_NAME);
  if (value.format > FORMAT_VERSION) {
    throw new BackupError(t('La copia es de una versión más nueva de Sísifo. Actualízalo para restaurarla.'));
  }
  const valid =
    typeof value.suiteVersion === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.includesSecrets === 'boolean' &&
    Array.isArray(value.apps) &&
    value.apps.every((app) => typeof app === 'string') &&
    Array.isArray(value.folders) &&
    value.folders.every(isFolder);
  if (!valid) throw invalid(MANIFEST_NAME);
  return value as Manifest;
}

/** Recorre el ZIP llamando a `visit` por cada entrada; lo cierra siempre. */
export async function eachEntry(file: string, visit: (entry: Entry, zip: ZipFile) => Promise<void>): Promise<void> {
  const zip = await openPromise(file, { lazyEntries: true, autoClose: false });
  try {
    for await (const entry of zip.eachEntry()) await visit(entry, zip);
  } finally {
    zip.close();
  }
}

/** Valida el ZIP entero: manifiesto, nombres y enlaces. */
export async function readZip(file: string): Promise<ZipContents> {
  let manifest: Manifest | null = null;
  const items: ZipItem[] = [];
  try {
    await eachEntry(file, async (entry, zip) => {
      if (((entry.externalFileAttributes >>> 16) & UNIX_TYPE_MASK) === UNIX_SYMLINK) throw invalid(entry.fileName);
      if (entry.fileName === MANIFEST_NAME) {
        manifest = parseManifest((await buffer(await zip.openReadStreamPromise(entry))).toString('utf8'));
        return;
      }
      const parts = entryParts(entry.fileName);
      if (parts === null) throw invalid(entry.fileName);
      items.push({ parts, directory: entry.fileName.endsWith('/'), size: entry.uncompressedSize });
    });
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw invalid(error instanceof Error ? error.message : String(error));
  }
  if (manifest === null) throw invalid(MANIFEST_NAME);
  return { manifest, items };
}
