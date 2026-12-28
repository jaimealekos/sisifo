// Enlace de un vault local con su vault remoto.
// El fichero vive dentro del propio vault: `.codice/local/link.json`.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isErrno } from './fs-errors.ts';
import { t } from '../i18n/index.ts';

/** Contenido de `.codice/local/link.json`. */
export interface VaultLink {
  /** URL del servidor sin barra final ni `/api/v1`. */
  serverUrl: string;
  /** Identificador del vault en el servidor (su nombre en las rutas del protocolo). */
  vaultId: string;
  /** Nombre visible del vault remoto. */
  vaultName: string;
}

/** Ruta absoluta del `link.json` de un vault. */
export function linkPath(folder: string): string {
  return join(folder, '.codice', 'local', 'link.json');
}

/** Ruta absoluta del índice del motor dentro del vault. */
export function indexPath(folder: string): string {
  return join(folder, '.codice', 'local', 'index.json');
}

/** Ruta absoluta del registro de sincronización dentro del vault. */
export function journalPath(folder: string): string {
  return join(folder, '.codice', 'local', 'sync-log.json');
}

/**
 * true si el enlace anterior no existe o apunta a otro servidor/vault: el estado
 * local queda obsoleto y hay que vaciarlo antes de enlazar.
 */
export function linkChanged(previous: VaultLink | null, next: Pick<VaultLink, 'serverUrl' | 'vaultId'>): boolean {
  return previous === null || previous.serverUrl !== next.serverUrl || previous.vaultId !== next.vaultId;
}

/** Borra índice y registro locales del vault; los ficheros no se tocan. */
export async function clearSyncState(folder: string): Promise<void> {
  await Promise.all([rm(indexPath(folder), { force: true }), rm(journalPath(folder), { force: true })]);
}

/** Error de un `link.json` dañado (JSON inválido o campos ausentes). */
export class DamagedLinkError extends Error {
  constructor(folder: string) {
    super(
      t('El enlace del vault «{folder}» está dañado. Corrige o borra {path} y vuelve a vincularlo.', {
        folder,
        path: linkPath(folder),
      }),
    );
    this.name = 'DamagedLinkError';
  }
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/**
 * Lee el enlace del vault; null si no existe. Lanza si el fichero existe pero
 * no es válido: es preferible avisar antes que sincronizar contra el vault equivocado.
 */
export async function readLink(folder: string): Promise<VaultLink | null> {
  let raw: string;
  try {
    raw = await readFile(linkPath(folder), 'utf8');
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return null;
    throw error;
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new DamagedLinkError(folder);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new DamagedLinkError(folder);
  const record = value as Record<string, unknown>;
  if (!isString(record.serverUrl) || !isString(record.vaultId) || !isString(record.vaultName)) {
    throw new DamagedLinkError(folder);
  }
  return { serverUrl: record.serverUrl, vaultId: record.vaultId, vaultName: record.vaultName };
}

/**
 * Lee el enlace previo para decidir si hay que vaciar el estado local.
 * Ausente o dañado → null; cualquier otro fallo (permisos…) se propaga con contexto.
 */
export async function readPreviousLink(folder: string): Promise<VaultLink | null> {
  try {
    return await readLink(folder);
  } catch (error) {
    if (error instanceof DamagedLinkError) return null;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(t('No se pudo leer el enlace del vault «{folder}»: {detail}. Vuelve a intentarlo.', { folder, detail }));
  }
}

/** Escribe el enlace con sangría de 2, creando `.codice/local/` si falta. */
export async function writeLink(folder: string, link: VaultLink): Promise<void> {
  const file = linkPath(folder);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(link, null, 2), 'utf8');
}
