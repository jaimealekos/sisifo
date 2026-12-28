// Importa un ZIP exportado de Notion («Markdown y CSV») en una carpeta nueva del
// vault. Valida rutas y límites, quita identificadores, resuelve choques de
// nombres, reescribe enlaces y deja además una nota con tabla por cada CSV corto.

import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { t } from '../i18n/index.ts';
import { isErrno } from './fs-errors.ts';
import { errorDetail, throwIfAborted } from './import-notion-common.ts';
import { MAX_CSV_TABLE_ROWS, csvToMarkdownTable, parseCsv } from './import-notion-csv.ts';
import { planNotionPaths } from './import-notion-paths.ts';
import { NOTION_ZIP_LIMITS, extractNotionZip } from './import-notion-zip.ts';
import type { ExtractedZipFile } from './import-notion-zip.ts';

/** Límites aplicados al ZIP importado. */
export const NOTION_IMPORT_LIMITS = NOTION_ZIP_LIMITS;

export interface NotionImportProgress {
  /** Ficheros escritos hasta ahora. */
  done: number;
  total: number;
  /** Ruta relativa del último fichero escrito. */
  current: string;
}

export type NotionImportProgressListener = (progress: NotionImportProgress) => void;

export interface NotionImportReport {
  /** Nombre de la carpeta nueva dentro del vault (`Notion AAAA-MM-DD`). */
  name: string;
  /** Ruta absoluta de esa carpeta nueva. */
  folder: string;
  /** Notas Markdown escritas (páginas y notas de tabla de los CSV). */
  notes: number;
  /** Ficheros no Markdown escritos (CSV, adjuntos…). */
  files: number;
  /** Rutas del ZIP que no se pudieron leer. */
  unreadable: string[];
}

interface OutputFile {
  destination: string;
  data: Buffer;
  kind: 'note' | 'file';
}

interface CollapseResult {
  files: ExtractedZipFile[];
  unreadable: string[];
}

function collapseCommonRoot(files: ExtractedZipFile[], unreadable: string[]): CollapseResult {
  if (files.length === 0) return { files, unreadable };
  let common: string | null = null;
  for (const file of files) {
    const slash = file.path.indexOf('/');
    if (slash <= 0) return { files, unreadable };
    const first = file.path.slice(0, slash);
    if (common === null) common = first;
    else if (common !== first) return { files, unreadable };
  }
  if (common === null) return { files, unreadable };
  const prefix = `${common}/`;
  const strip = (path: string): string => (path.startsWith(prefix) ? path.slice(prefix.length) : path);
  return {
    files: files.map((file) => ({ path: strip(file.path), data: file.data })),
    unreadable: unreadable.map(strip),
  };
}

function formatDate(date: Date | number): string {
  const value = typeof date === 'number' ? new Date(date) : date;
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error(t('La fecha de la importación no es válida.'));
  }
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function ensureVaultFolder(vaultFolder: string): Promise<void> {
  let info;
  try {
    info = await stat(vaultFolder);
  } catch (error) {
    if (isErrno(error, 'ENOENT')) {
      throw new Error(t('La carpeta del vault no existe: «{folder}».', { folder: vaultFolder }));
    }
    throw new Error(
      t('No se pudo leer la carpeta del vault «{folder}»: {reason}.', {
        folder: vaultFolder,
        reason: errorDetail(error),
      }),
    );
  }
  if (!info.isDirectory()) {
    throw new Error(t('La ruta del vault no es una carpeta: «{folder}».', { folder: vaultFolder }));
  }
}

async function createImportFolder(
  vaultFolder: string,
  dateText: string,
): Promise<{ name: string; folder: string }> {
  let counter = 1;
  for (;;) {
    const name = counter === 1 ? `Notion ${dateText}` : `Notion ${dateText} (${counter})`;
    const folder = join(vaultFolder, name);
    try {
      await mkdir(folder);
      return { name, folder };
    } catch (error) {
      if (isErrno(error, 'EEXIST')) {
        counter += 1;
        continue;
      }
      throw new Error(
        t('No se pudo crear la carpeta de importación «{folder}»: {reason}.', {
          folder: name,
          reason: errorDetail(error),
        }),
      );
    }
  }
}

function csvNoteName(destination: string): string {
  const slash = destination.lastIndexOf('/');
  const base = slash === -1 ? destination : destination.slice(slash + 1);
  const stem = base.replace(/\.csv$/i, '');
  return `${stem === '' ? t('Sin título') : stem}.md`;
}

function decodeUtf8(data: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
}

/**
 * Importa el ZIP exportado de Notion en una carpeta nueva `Notion AAAA-MM-DD`
 * dentro del vault. Si falla o se cancela, borra solo esa carpeta nueva.
 */
export async function importNotion(
  zipPath: string,
  vaultFolder: string,
  date: Date | number,
  signal?: AbortSignal,
  onProgress?: NotionImportProgressListener,
): Promise<NotionImportReport> {
  throwIfAborted(signal);
  const zipName = basename(zipPath);

  let zipInfo;
  try {
    zipInfo = await stat(zipPath);
  } catch (error) {
    if (isErrno(error, 'ENOENT')) {
      throw new Error(t('No se encontró el fichero «{file}».', { file: zipName }));
    }
    throw new Error(
      t('No se pudo leer «{file}»: {reason}.', { file: zipName, reason: errorDetail(error) }),
    );
  }
  if (!zipInfo.isFile()) throw new Error(t('«{file}» no es un fichero.', { file: zipName }));
  if (extname(zipPath).toLowerCase() !== '.zip') {
    throw new Error(
      t('«{file}» no es un ZIP. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».', {
        file: zipName,
      }),
    );
  }

  const dateText = formatDate(date);
  await ensureVaultFolder(vaultFolder);

  const extraction = await extractNotionZip(zipPath, signal);
  throwIfAborted(signal);

  const collapsed = collapseCommonRoot(extraction.files, extraction.unreadable);
  const files = collapsed.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (files.length === 0) {
    throw new Error(
      t('El ZIP «{file}» está vacío. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».', {
        file: zipName,
      }),
    );
  }
  if (!files.some((file) => /\.(?:md|csv)$/i.test(file.path))) {
    throw new Error(
      t('El ZIP «{file}» no contiene notas de Notion. Se esperaba un ZIP exportado en «Markdown y CSV».', {
        file: zipName,
      }),
    );
  }

  const plan = planNotionPaths(files);
  const unreadable = new Set<string>(collapsed.unreadable);
  const outputs: OutputFile[] = [];

  for (const file of files) {
    throwIfAborted(signal);
    const destination = plan.destinationFor(file.path);
    if (destination === undefined) {
      throw new Error(t('No se encontró la ruta importada de «{file}».', { file: file.path }));
    }
    const lower = file.path.toLowerCase();

    if (lower.endsWith('.md')) {
      let data = file.data;
      try {
        const text = decodeUtf8(file.data);
        data = Buffer.from(plan.rewriteLinks(file.path, text), 'utf8');
      } catch {
        unreadable.add(file.path);
      }
      outputs.push({ destination, data, kind: 'note' });
      continue;
    }

    if (lower.endsWith('.csv')) {
      outputs.push({ destination, data: file.data, kind: 'file' });
      try {
        const rows = parseCsv(decodeUtf8(file.data));
        if (rows.length > 0 && rows.length <= MAX_CSV_TABLE_ROWS) {
          const noteDestination = plan.allocateSibling(file.path, csvNoteName(destination));
          outputs.push({
            destination: noteDestination,
            data: Buffer.from(csvToMarkdownTable(rows), 'utf8'),
            kind: 'note',
          });
        }
      } catch {
        unreadable.add(file.path);
      }
      continue;
    }

    outputs.push({ destination, data: file.data, kind: 'file' });
  }

  throwIfAborted(signal);
  let importFolder: string | null = null;
  try {
    const created = await createImportFolder(vaultFolder, dateText);
    importFolder = created.folder;

    for (let index = 0; index < outputs.length; index += 1) {
      throwIfAborted(signal);
      const output = outputs[index]!;
      const fullPath = join(created.folder, ...output.destination.split('/'));
      try {
        await mkdir(dirname(fullPath), { recursive: true });
        await writeFile(fullPath, output.data);
      } catch (error) {
        throw new Error(
          t('No se pudo escribir «{file}» en el vault: {reason}.', {
            file: output.destination,
            reason: errorDetail(error),
          }),
        );
      }
      throwIfAborted(signal);
      if (onProgress !== undefined) {
        try {
          onProgress({ done: index + 1, total: outputs.length, current: output.destination });
        } catch (error) {
          console.error('El aviso de progreso de la importación falló:', error);
        }
      }
      throwIfAborted(signal);
    }

    const notes = outputs.filter((output) => output.kind === 'note').length;
    return {
      name: created.name,
      folder: created.folder,
      notes,
      files: outputs.length - notes,
      unreadable: [...unreadable].sort(),
    };
  } catch (error) {
    if (importFolder !== null) {
      try {
        await rm(importFolder, { recursive: true, force: true });
      } catch (cleanupError) {
        console.error(`No se pudo borrar la carpeta de la importación fallida «${importFolder}»:`, cleanupError);
      }
    }
    throw error;
  }
}
