// Hacer la copia: ZIP Zip64 por flujo en `<destino>.parcial`, renombrado al acabar.

import { createWriteStream } from 'node:fs';
import { open, realpath, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import { t } from '../i18n/index.ts';
import type { FileHandle } from 'node:fs/promises';
import type { BackupOutcome, BackupProgress } from '../suite-preload.ts';
import { BackupError, checkFolder, collect } from './collect.ts';
import type { Collection, SourceItem, WorkFolder } from './collect.ts';
import { FORMAT_VERSION, isInside, MANIFEST_NAME, PARTIAL_SUFFIX } from './layout.ts';
import type { Manifest } from './layout.ts';

/** Espera máxima para que una carpeta de trabajo conteste. */
const FOLDER_TIMEOUT_MS = 10_000;

export interface CreateBackupOptions {
  /** Fichero ZIP de destino. */
  target: string;
  dataRoot: string;
  workFolders: readonly WorkFolder[];
  includeSecrets: boolean;
  suiteVersion: string;
  now(): number;
  onProgress?(progress: BackupProgress): void;
  signal?: AbortSignal;
  folderTimeoutMs?: number;
  /** Abre un fichero para leerlo; por defecto, el de Node. */
  openFile?(path: string): Promise<FileHandle>;
}

/** Un fichero ha fallado a media lectura: la entrada ya está empezada y hay que rehacer el ZIP. */
class BrokenRead {
  readonly item: SourceItem;
  constructor(item: SourceItem) {
    this.item = item;
  }
}

async function assertOutside(options: CreateBackupOptions): Promise<void> {
  const real = (path: string): Promise<string> => realpath(path).catch(() => resolve(path));
  const destination = await real(dirname(resolve(options.target)));
  for (const source of [options.dataRoot, ...options.workFolders.map((folder) => folder.path)]) {
    if (isInside(await real(source), destination)) {
      throw new BackupError(t('La copia no se puede guardar dentro de lo que se copia: {folder}', { folder: source }));
    }
  }
}

/** Escribe el ZIP entero en `partial`; devuelve los ficheros que no se pudieron abrir. */
async function writeZip(
  partial: string,
  options: CreateBackupOptions,
  collection: Collection,
  broken: ReadonlySet<string>,
): Promise<string[]> {
  const { signal, openFile = (path: string) => open(path, 'r') } = options;
  const timeoutMs = options.folderTimeoutMs ?? FOLDER_TIMEOUT_MS;
  const zip = new ZipFile();
  const written = pipeline(zip.outputStream, createWriteStream(partial, { flush: true }), { signal });
  // Un fallo al escribir (disco lleno, destino perdido) corta la espera del fichero en curso.
  const failed = new Promise<never>((_, reject) => {
    written.catch(reject);
    zip.on('error', reject);
  });
  failed.catch(() => {});
  const manifest: Manifest = {
    format: FORMAT_VERSION,
    suiteVersion: options.suiteVersion,
    createdAt: options.now(),
    includesSecrets: options.includeSecrets,
    apps: collection.apps,
    folders: collection.folders,
  };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), MANIFEST_NAME, { forceZip64Format: true });

  const skipped: string[] = [];
  const totalFiles = collection.items.filter((item) => !item.directory).length;
  let files = 0;
  options.onProgress?.({ files, totalFiles });
  try {
    for (const item of collection.items) {
      signal?.throwIfAborted();
      if (item.directory) {
        zip.addEmptyDirectory(item.entry);
        continue;
      }
      let handle;
      let mtime: Date;
      try {
        if (broken.has(item.source)) throw new Error('lectura rota');
        handle = await openFile(item.source);
        await handle.read(Buffer.alloc(1), 0, 1, 0);
        mtime = (await handle.stat()).mtime;
      } catch {
        await handle?.close();
        if (item.root !== null) await checkFolder(item.root, timeoutMs);
        skipped.push(item.source);
        options.onProgress?.({ files: ++files, totalFiles });
        continue;
      }
      const stream = handle.createReadStream({ start: 0 });
      try {
        zip.addReadStream(stream, item.entry, { mtime, forceZip64Format: true });
        await Promise.race([
          finished(stream, { signal }).catch(() => {
            signal?.throwIfAborted();
            throw new BrokenRead(item);
          }),
          failed,
        ]);
      } finally {
        stream.destroy();
      }
      options.onProgress?.({ files: ++files, totalFiles });
    }
    zip.end({ forceZip64Format: true, comment: '' });
    await written;
  } catch (error) {
    (zip.outputStream as NodeJS.ReadableStream & { destroy(): void }).destroy();
    await written.catch(() => {});
    throw error;
  }
  return skipped;
}

export async function createBackup(options: CreateBackupOptions): Promise<BackupOutcome> {
  const partial = `${options.target}${PARTIAL_SUFFIX}`;
  try {
    await assertOutside(options);
    const collection = await collect(
      options.dataRoot,
      options.workFolders,
      options.includeSecrets,
      options.folderTimeoutMs ?? FOLDER_TIMEOUT_MS,
    );
    const broken = new Set<string>();
    for (;;) {
      try {
        const unreadable = await writeZip(partial, options, collection, broken);
        options.signal?.throwIfAborted();
        await rename(partial, options.target);
        return { status: 'done', file: options.target, skipped: [...collection.skipped, ...unreadable] };
      } catch (error) {
        if (!(error instanceof BrokenRead)) throw error;
        if (error.item.root !== null) await checkFolder(error.item.root, options.folderTimeoutMs ?? FOLDER_TIMEOUT_MS);
        broken.add(error.item.source);
      }
    }
  } catch (error) {
    await rm(partial, { force: true });
    if (options.signal?.aborted) return { status: 'cancelled' };
    if (error instanceof BackupError) return { status: 'error', message: error.message };
    const reason = error instanceof Error ? error.message : String(error);
    return { status: 'error', message: t('No se pudo hacer la copia: {error}', { error: reason }) };
  }
}
