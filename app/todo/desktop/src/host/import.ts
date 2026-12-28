// Lectura de ficheros de importación de tareas (CSV de Todoist, Tasks.json de Google Tasks y
// sus ZIP) y resumen previo con `@todo/core`. No importa `electron`: se prueba con Node a secas.

import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { t } from '../i18n/index.ts';
import yauzl from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import { isTodoistCsv, parseGoogleTasksFiles, parseTodoistFiles } from '@todo/core';
import type { ImportFile, ImportResult, TodoList } from '@todo/core';

/** Tamaño máximo (descomprimido en ZIP) que se acepta importar. */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
const MEGABYTE = 1024 * 1024;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tooLargeMessage(name: string, limitBytes: number): string {
  return t('El fichero «{file}» supera el límite de {limit} MB.', {
    file: name,
    limit: limitBytes / MEGABYTE,
  });
}

function zipTooLargeMessage(file: string, limitBytes: number): string {
  return t('El ZIP «{file}» supera el límite de {limit} MB descomprimidos.', {
    file,
    limit: limitBytes / MEGABYTE,
  });
}

function isRelevantEntry(entryName: string): boolean {
  const normalized = entryName.replaceAll('\\', '/');
  if (normalized.startsWith('__MACOSX/')) return false;
  if (normalized.split('/').some((part) => part.startsWith('._'))) return false;
  const base = basename(normalized).toLowerCase();
  // En una copia de Google (Takeout) los CSV son de Drive, YouTube…
  return base === 'tasks.json' || (base.endsWith('.csv') && !/^takeout\//i.test(normalized));
}

function openZip(file: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (error, zipfile) => {
      if (error !== null || zipfile === undefined) {
        reject(
          new Error(
            t('No se pudo abrir el ZIP «{file}»: {reason}', {
              file: basename(file),
              reason: error === null ? t('archivo vacío') : messageOf(error),
            }),
          ),
        );
        return;
      }
      resolve(zipfile);
    });
  });
}

function readZipEntries(zipfile: ZipFile, file: string, limitBytes: number): Promise<ImportFile[]> {
  const displayName = basename(file);
  return new Promise((resolve, reject) => {
    let settled = false;
    let total = 0;
    const files: ImportFile[] = [];

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      zipfile.close();
      reject(error);
    };

    const failLarge = (): void => fail(new Error(zipTooLargeMessage(displayName, limitBytes)));

    zipfile.on('error', (error) => {
      fail(
        new Error(
          t('No se pudo leer el ZIP «{file}»: {reason}', {
            file: displayName,
            reason: messageOf(error),
          }),
        ),
      );
    });

    zipfile.on('entry', (entry: Entry) => {
      if (settled) return;
      if (entry.fileName.endsWith('/') || !isRelevantEntry(entry.fileName)) {
        zipfile.readEntry();
        return;
      }
      // Solo cuenta lo que se importa: una copia de Google puede traer gigas de otras cosas.
      total += entry.uncompressedSize;
      if (entry.uncompressedSize > limitBytes || total > limitBytes) {
        failLarge();
        return;
      }
      zipfile.openReadStream(entry, (error, stream) => {
        if (error !== null) {
          fail(
            new Error(
              t('No se pudo leer «{name}» del ZIP: {reason}', {
                name: entry.fileName,
                reason: messageOf(error),
              }),
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          if (settled) return;
          size += chunk.length;
          if (size > limitBytes) {
            stream.destroy();
            failLarge();
            return;
          }
          chunks.push(chunk);
        });
        stream.on('error', (streamError) => {
          fail(
            new Error(
              t('No se pudo leer «{name}» del ZIP: {reason}', {
                name: entry.fileName,
                reason: messageOf(streamError),
              }),
            ),
          );
        });
        stream.on('end', () => {
          if (settled) return;
          const text = Buffer.concat(chunks).toString('utf8');
          const foreign = entry.fileName.toLowerCase().endsWith('.csv') && !isTodoistCsv(text);
          if (!foreign) files.push({ name: entry.fileName, text });
          zipfile.readEntry();
        });
      });
    });

    zipfile.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(files);
    });

    zipfile.readEntry();
  });
}

async function readZip(file: string, limitBytes: number): Promise<ImportFile[]> {
  const zipfile = await openZip(file);
  return readZipEntries(zipfile, file, limitBytes);
}

/** Lee los ficheros indicados; los ZIP se abren y solo se extraen sus CSV y Tasks.json. */
export async function readImportFiles(
  paths: readonly string[],
  limitBytes = MAX_IMPORT_BYTES,
): Promise<ImportFile[]> {
  if (paths.length === 0) throw new Error(t('No se eligió ningún fichero para importar.'));
  const files: ImportFile[] = [];
  for (const path of paths) {
    const name = basename(path);
    let info;
    try {
      info = await stat(path);
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(t('No se encontró el fichero «{file}».', { file: name }));
      }
      throw new Error(t('No se pudo leer «{file}»: {reason}', { file: name, reason: messageOf(error) }));
    }
    if (!info.isFile()) throw new Error(t('«{file}» no es un fichero.', { file: name }));
    const extension = extname(path).toLowerCase();
    if (extension === '.zip') {
      const entries = await readZip(path, limitBytes);
      if (entries.length === 0) {
        throw new Error(t('El ZIP «{file}» no contiene tareas de Todoist ni de Google Tasks.', { file: name }));
      }
      files.push(...entries);
    } else if (extension === '.csv' || extension === '.json') {
      if (info.size > limitBytes) throw new Error(tooLargeMessage(name, limitBytes));
      try {
        files.push({ name, text: await readFile(path, 'utf8') });
      } catch (error) {
        throw new Error(t('No se pudo leer «{file}»: {reason}', { file: name, reason: messageOf(error) }));
      }
    } else {
      throw new Error(
        t('«{file}» no es un CSV de Todoist, un Tasks.json de Google Tasks ni un ZIP.', { file: name }),
      );
    }
  }
  return files;
}

/** Analiza los ficheros ya leídos y devuelve las listas con su resumen previo. */
export function parseImportFiles(files: readonly ImportFile[], newId: () => string): ImportResult {
  if (files.length === 0) throw new Error(t('No hay ficheros que importar.'));
  const csv: ImportFile[] = [];
  const json: ImportFile[] = [];
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv')) csv.push(file);
    else if (lower.endsWith('.json')) json.push(file);
    else {
      throw new Error(
        t('«{file}» no es un CSV de Todoist ni un Tasks.json de Google Tasks.', { file: file.name }),
      );
    }
  }

  const lists: TodoList[] = [];
  let dates = 0;
  let notes = 0;
  if (csv.length > 0) {
    const result = parseTodoistFiles(csv, newId);
    lists.push(...result.lists);
    dates += result.summary.discarded.dates;
    notes += result.summary.discarded.notes;
  }
  if (json.length > 0) {
    const result = parseGoogleTasksFiles(json, newId);
    lists.push(...result.lists);
    dates += result.summary.discarded.dates;
    notes += result.summary.discarded.notes;
  }
  const tasks = lists.reduce((total, list) => total + list.tasks.length, 0);
  return { lists, summary: { lists: lists.length, tasks, discarded: { dates, notes } } };
}
