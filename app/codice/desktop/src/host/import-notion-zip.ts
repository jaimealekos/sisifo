// Lectura de un ZIP exportado de Notion: valida rutas, aplica límites de tamaño,
// número de ficheros y anidamiento, y descomprime los ZIP que lleva dentro.

import { basename } from 'node:path';
import yauzl from 'yauzl';
import type { Entry, ZipFile } from 'yauzl';
import { t } from '../i18n/index.ts';
import { NotionImportAbortedError, throwIfAborted } from './import-notion-common.ts';

/** Límites explícitos de una importación de Notion. */
export const NOTION_ZIP_LIMITS = {
  /** Tamaño total descomprimido máximo, en bytes (200 MB). */
  maxUncompressedBytes: 200 * 1024 * 1024,
  /** Número máximo de ficheros del ZIP (los ZIP anidados cuentan como uno). */
  maxEntries: 5000,
  /** Niveles de ZIP dentro del ZIP principal (el principal es el nivel 0). */
  maxZipDepth: 2,
} as const;

const MEGABYTE = 1024 * 1024;

export interface ExtractedZipFile {
  /** Ruta relativa dentro del árbol virtual extraído. */
  path: string;
  data: Buffer;
}

export interface NotionZipExtraction {
  files: ExtractedZipFile[];
  unreadable: string[];
}

/** Se superó alguno de los límites de la importación. */
export class NotionZipLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotionZipLimitError';
  }
}

/** Alguna ruta del ZIP no es segura o no vale en Windows. */
export class NotionZipPathError extends Error {
  constructor(rawPath: string) {
    super(t('El ZIP contiene una ruta no permitida: «{path}».', { path: rawPath }));
    this.name = 'NotionZipPathError';
  }
}

/** El fichero no se puede abrir como ZIP. */
export class NotionInvalidZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotionInvalidZipError';
  }
}

interface ExtractionState {
  files: ExtractedZipFile[];
  /** Contenido por ruta, para detectar las repetidas entre ZIP internos. */
  byPath: Map<string, Buffer>;
  unreadable: Set<string>;
  totalBytes: number;
  fileCount: number;
  signal?: AbortSignal;
}

function sizeLimitMessage(): string {
  return t('El ZIP supera el límite de {limit} MB descomprimidos.', {
    limit: NOTION_ZIP_LIMITS.maxUncompressedBytes / MEGABYTE,
  });
}

function countLimitMessage(): string {
  return t('El ZIP tiene más de {count} ficheros; no se puede importar.', {
    count: NOTION_ZIP_LIMITS.maxEntries,
  });
}

function depthLimitMessage(): string {
  return t('El ZIP tiene demasiados niveles de ZIP anidados (máximo {max}).', {
    max: NOTION_ZIP_LIMITS.maxZipDepth,
  });
}

function directoryOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

function joinVirtualPath(base: string, path: string): string {
  return base === '' ? path : `${base}/${path}`;
}

function isWindowsReservedName(segment: string): boolean {
  const base = (segment.split('.')[0] ?? '').trim().toUpperCase();
  return /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(base);
}

/** Valida la ruta de una entrada del ZIP y la devuelve normalizada con `/`. */
export function validateZipEntryPath(rawPath: string, isDirectory: boolean): string {
  if (rawPath === '' || rawPath.includes('\0')) throw new NotionZipPathError(rawPath);
  let normalized = rawPath.replaceAll('\\', '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) throw new NotionZipPathError(rawPath);
  if (isDirectory) normalized = normalized.replace(/\/+$/, '');
  if (normalized === '') throw new NotionZipPathError(rawPath);

  const segments: string[] = [];
  for (const segment of normalized.split('/')) {
    if (segment === '.') continue;
    if (segment === '' || segment === '..') throw new NotionZipPathError(rawPath);
    if (/[<>:"|?*\u0000-\u001f]/.test(segment)) throw new NotionZipPathError(rawPath);
    if (segment.endsWith('.') || segment.endsWith(' ')) throw new NotionZipPathError(rawPath);
    if (isWindowsReservedName(segment)) throw new NotionZipPathError(rawPath);
    segments.push(segment);
  }
  if (segments.length === 0) throw new NotionZipPathError(rawPath);
  return segments.join('/');
}

function isIgnoredZipPath(path: string): boolean {
  const segments = path.split('/');
  if (segments[0] === '__MACOSX') return true;
  if (segments.some((segment) => segment.startsWith('._'))) return true;
  const name = segments[segments.length - 1] ?? '';
  return name === '.DS_Store' || name === 'Thumbs.db';
}

function mapYauzlError(error: Error): Error {
  const pathPrefixes = ['invalid characters in fileName: ', 'absolute path: ', 'invalid relative path: '];
  for (const prefix of pathPrefixes) {
    if (error.message.startsWith(prefix)) {
      return new NotionZipPathError(error.message.slice(prefix.length));
    }
  }
  return new NotionInvalidZipError(t('No se pudo leer el ZIP: {reason}.', { reason: error.message }));
}

function openZipFile(path: string): Promise<ZipFile> {
  const message = t(
    'No se pudo abrir «{file}» como ZIP. Se esperaba un ZIP exportado de Notion en «Markdown y CSV».',
    { file: basename(path) },
  );
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, validateEntrySizes: false }, (error, zipfile) => {
      if (error !== null || zipfile === undefined) {
        reject(new NotionInvalidZipError(message));
        return;
      }
      resolve(zipfile);
    });
  });
}

function openZipBuffer(buffer: Buffer, label: string): Promise<ZipFile> {
  const message = t('No se pudo leer el ZIP «{file}»: no es un ZIP válido.', { file: label });
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: false }, (error, zipfile) => {
      if (error !== null || zipfile === undefined) {
        reject(new NotionInvalidZipError(message));
        return;
      }
      resolve(zipfile);
    });
  });
}

function readEntryStream(zipfile: ZipFile, entry: Entry, state: ExtractionState): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    zipfile.openReadStream(entry, (error, stream) => {
      if (error !== null || stream === undefined) {
        fail(error ?? new Error(t('No se pudo leer «{name}» del ZIP.', { name: entry.fileName })));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        if (settled) return;
        if (state.signal?.aborted === true) {
          stream.destroy();
          fail(new NotionImportAbortedError());
          return;
        }
        state.totalBytes += chunk.length;
        if (state.totalBytes > NOTION_ZIP_LIMITS.maxUncompressedBytes) {
          stream.destroy();
          fail(new NotionZipLimitError(sizeLimitMessage()));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', (streamError) => fail(streamError));
      stream.on('end', () => {
        if (settled) return;
        settled = true;
        resolve(Buffer.concat(chunks));
      });
    });
  });
}

/**
 * Añade un fichero extraído. Dos ZIP internos pueden traer la misma ruta: si el contenido es igual
 * basta uno; si no, el segundo entra con otro nombre en vez de pisar al primero.
 */
function addFile(state: ExtractionState, path: string, data: Buffer): void {
  const dot = path.lastIndexOf('.');
  const cut = dot > path.lastIndexOf('/') + 1 ? dot : path.length;
  let candidate = path;
  for (let n = 2; ; n += 1) {
    const existing = state.byPath.get(candidate);
    if (existing === undefined) break;
    if (existing.equals(data)) return;
    candidate = `${path.slice(0, cut)} (${n})${path.slice(cut)}`;
  }
  state.byPath.set(candidate, data);
  state.files.push({ path: candidate, data });
}

function readArchive(
  zipfile: ZipFile,
  baseDir: string,
  depth: number,
  state: ExtractionState,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      try {
        zipfile.close();
      } catch {
        // El ZIP ya puede estar cerrado si yauzl emitió un error con autoClose.
      }
      reject(error);
    };

    const continueReading = (): void => {
      if (settled) return;
      zipfile.readEntry();
    };

    const handleEntry = async (entry: Entry): Promise<void> => {
      throwIfAborted(state.signal);
      const rawName = entry.fileName;
      const isDirectory = rawName.endsWith('/') || rawName.endsWith('\\');
      const validated = validateZipEntryPath(rawName, isDirectory);
      if (isDirectory) return;
      if (isIgnoredZipPath(validated)) return;

      const fullPath = joinVirtualPath(baseDir, validated);
      if (state.fileCount + 1 > NOTION_ZIP_LIMITS.maxEntries) {
        throw new NotionZipLimitError(countLimitMessage());
      }
      state.fileCount += 1;

      if (entry.uncompressedSize > NOTION_ZIP_LIMITS.maxUncompressedBytes - state.totalBytes) {
        throw new NotionZipLimitError(sizeLimitMessage());
      }

      let buffer: Buffer;
      try {
        buffer = await readEntryStream(zipfile, entry, state);
      } catch (error) {
        if (
          error instanceof NotionImportAbortedError ||
          error instanceof NotionZipLimitError
        ) {
          throw error;
        }
        state.unreadable.add(fullPath);
        return;
      }

      if (fullPath.toLowerCase().endsWith('.zip')) {
        const nextDepth = depth + 1;
        if (nextDepth > NOTION_ZIP_LIMITS.maxZipDepth) {
          throw new NotionZipLimitError(depthLimitMessage());
        }
        try {
          const nested = await openZipBuffer(buffer, fullPath);
          await readArchive(nested, directoryOf(fullPath), nextDepth, state);
        } catch (error) {
          if (
            error instanceof NotionImportAbortedError ||
            error instanceof NotionZipLimitError ||
            error instanceof NotionZipPathError
          ) {
            throw error;
          }
          if (error instanceof NotionInvalidZipError) {
            state.unreadable.add(fullPath);
            addFile(state, fullPath, buffer);
            return;
          }
          throw error;
        }
        return;
      }

      addFile(state, fullPath, buffer);
    };

    zipfile.on('entry', (entry: Entry) => {
      if (settled) return;
      void handleEntry(entry).then(
        () => continueReading(),
        (error: unknown) => fail(error),
      );
    });
    zipfile.on('end', () => {
      if (settled) return;
      settled = true;
      zipfile.close();
      resolve();
    });
    zipfile.on('error', (error: Error) => {
      fail(mapYauzlError(error));
    });

    try {
      throwIfAborted(state.signal);
    } catch (error) {
      fail(error);
      return;
    }
    zipfile.readEntry();
  });
}

/** Lee y valida un ZIP de Notion; los ZIP anidados se descomprimen en el mismo árbol. */
export async function extractNotionZip(zipPath: string, signal?: AbortSignal): Promise<NotionZipExtraction> {
  const state: ExtractionState = {
    files: [],
    byPath: new Map(),
    unreadable: new Set<string>(),
    totalBytes: 0,
    fileCount: 0,
    signal,
  };
  const zipfile = await openZipFile(zipPath);
  await readArchive(zipfile, '', 0, state);
  return { files: state.files, unreadable: [...state.unreadable] };
}
