// Utilidades de índice, fallos por fichero y registro compartidas por pull y push.
// y §3.2.

import type { FileId, IndexEntry, SyncLogAction, SyncLogEntry } from '../types.ts';
import { NetworkError, ServerError, VaultUnavailableError } from '../errors.ts';
import { conflictCopyPath } from '../merge/index.ts';
import type { EngineContext } from './engine.ts';

/** Guarda (upsert) una entrada, con la marca del último éxito, y confirma el lote. */
export async function putEntry(ctx: EngineContext, entry: IndexEntry): Promise<void> {
  const saved: IndexEntry = { ...entry, syncedAt: ctx.clock.now() };
  ctx.entries.set(saved.id, saved);
  await ctx.commit({ put: [saved] });
}

/** Quita una entrada del índice y confirma el lote. */
export async function removeEntry(ctx: EngineContext, id: FileId): Promise<void> {
  ctx.entries.delete(id);
  await ctx.commit({ remove: [id] });
}

/** Ruta libre para la copia de conflicto de `path`, sin pisar ficheros existentes. */
export async function conflictPathFor(ctx: EngineContext, path: string): Promise<string> {
  const existing = new Set((await ctx.fs.list()).keys());
  return conflictCopyPath(path, ctx.config.deviceName, new Date(ctx.clock.now()), (candidate) => existing.has(candidate));
}

/** Añade una entrada al registro con la hora del reloj. */
export function log(ctx: EngineContext, entry: Omit<SyncLogEntry, 'at'>): void {
  ctx.emit({ type: 'log', entry: { at: ctx.clock.now(), ...entry } });
}

/**
 * true si el error es del vault o de la red: aborta el ciclo. Cualquier otro
 * error se trata como fallo del fichero concreto y el ciclo sigue.
 */
export function isAbortError(error: unknown): boolean {
  if (error instanceof NetworkError || error instanceof VaultUnavailableError) return true;
  if (error instanceof ServerError) {
    return error.status === 401 || error.status === 403 || error.status >= 500 || error.code === 'vault_not_found';
  }
  return false;
}

function describeError(error: unknown): { reason: string; code: string } {
  if (error instanceof ServerError) return { reason: error.message, code: error.code };
  if (error instanceof Error) return { reason: error.message, code: 'unknown' };
  return { reason: String(error), code: 'unknown' };
}

/** Registra el fallo de un fichero y programa el siguiente intento con espera creciente. */
export function recordFailure(
  ctx: EngineContext,
  path: string,
  error: unknown,
  direction: 'up' | 'down',
  remoteId?: string,
  stat?: { size: number; mtime: number },
): void {
  ctx.beginWork();
  const attempts = (ctx.failures.get(path)?.attempts ?? 0) + 1;
  const delay = Math.min(ctx.config.retryBaseMs * 2 ** (attempts - 1), ctx.config.retryMaxMs);
  const { reason, code } = describeError(error);
  ctx.failures.set(path, {
    reason,
    code,
    attempts,
    nextAt: ctx.clock.now() + delay,
    direction,
    remoteId,
    size: stat?.size,
    mtime: stat?.mtime,
  });
  log(ctx, { action: 'failed', direction, path, detail: reason });
}

/** true si hay que saltarse el fichero: fallo registrado, aún no toca reintentar y sin editar. */
export function failurePending(ctx: EngineContext, path: string, stat?: { size: number; mtime: number }): boolean {
  const failure = ctx.failures.get(path);
  if (failure === undefined) return false;
  if (stat !== undefined && failure.size !== undefined && (stat.size !== failure.size || stat.mtime !== failure.mtime)) {
    return false; // El fichero se editó: se reintenta ya.
  }
  return ctx.clock.now() < failure.nextAt;
}

/** Quita el fallo de `path`; emite `retry-ok` si lo había. */
export function clearFailure(ctx: EngineContext, path: string): boolean {
  const failure = ctx.failures.get(path);
  if (failure === undefined) return false;
  ctx.beginWork();
  ctx.failures.delete(path);
  log(ctx, { action: 'retry-ok', direction: failure.direction, path, detail: 'recuperado tras el fallo' });
  return true;
}

/** Registra el éxito de un fichero; si venía de fallo, en su lugar emite `retry-ok`. */
export function logTreatment(
  ctx: EngineContext,
  key: string,
  entry: { action: SyncLogAction; direction: 'up' | 'down' | 'none'; path?: string; to?: string; bytes?: number; detail?: string },
): void {
  ctx.beginWork();
  if (!clearFailure(ctx, key)) log(ctx, entry);
}
