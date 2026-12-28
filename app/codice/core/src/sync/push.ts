// Fase de subida del motor: escanea el vault y sube los cambios locales.
//, sección «Subida (push)», y el diseño.

import type { IndexEntry, LocalChange, WriteResult } from '../types.ts';
import { ServerError } from '../errors.ts';
import { sha256Hex } from '../hash.ts';
import { scan } from './scanner.ts';
import type { CycleState, EngineContext } from './engine.ts';
import {
  conflictPathFor,
  failurePending,
  isAbortError,
  logTreatment,
  putEntry,
  recordFailure,
  removeEntry,
} from './entries.ts';

export interface PushOptions {
  isLastRound: boolean;
}

type DeletedChange = Extract<LocalChange, { kind: 'deleted' }>;

/** Entrada con `opId` ya asignado (garantizado por `ensureOpId`). */
type EntryWithOp = IndexEntry & { opId: string };

/** Sube los cambios locales detectados por el escáner. */
export async function push(ctx: EngineContext, state: CycleState, options: PushOptions): Promise<void> {
  const result = await scan(ctx.fs, [...ctx.entries.values()]);
  await ctx.commit({ put: result.touched });
  ctx.addProgressTotal(state, result.changes.length);
  const fsInvalid = ctx.fs.invalidPaths === undefined ? [] : await ctx.fs.invalidPaths();
  state.invalid = [...result.invalid, ...fsInvalid];
  const invalidPaths = new Set(fsInvalid.map((item) => item.path));

  const deletes = result.changes.filter(isBlockableDelete);
  const confirmed = ctx.consumeDeletesConfirmation();
  let blockDeletes = false;
  if (!confirmed && deletes.length >= ctx.config.massDeleteThreshold) {
    blockDeletes = true;
    state.deletesBlocked = deletes.length;
    const paths = deletes.map((change) => change.entry.path);
    const notice = JSON.stringify(paths);
    if (ctx.getMassDeleteNotice() !== notice) {
      ctx.emit({ type: 'mass-delete', paths });
      ctx.setMassDeleteNotice(notice);
    }
  } else {
    ctx.setMassDeleteNotice('');
  }

  for (const change of result.changes) {
    try {
      const { path, stat } = changeOutcome(change);
      if (invalidPaths.has(path) || failurePending(ctx, path, stat)) continue;
      try {
        if (change.kind === 'created') {
          // Se lee antes de crear la entrada: si falla, no queda un hueco a medias en el índice.
          const data = await ctx.fs.read(change.path);
          const entry: IndexEntry = {
            id: ctx.newId(),
            path: change.path,
            version: 0,
            hash: '',
            size: 0,
            mtime: 0,
            opId: ctx.newId(),
          };
          ctx.entries.set(entry.id, entry);
          await ctx.commit({ put: [entry] });
          await upload(ctx, state, options, entry, change.path, change.size, change.mtime, data);
        } else if (change.kind === 'modified') {
          await upload(ctx, state, options, change.entry, change.entry.path, change.size, change.mtime);
        } else if (change.kind === 'moved') {
          await upload(ctx, state, options, change.entry, change.path, change.size, change.mtime);
        } else {
          await remove(ctx, state, change.entry, blockDeletes);
        }
      } catch (error) {
        // Un problema del vault o de la red aborta el ciclo; el del fichero se anota y se sigue.
        if (isAbortError(error)) throw error;
        recordFailure(ctx, path, error, 'up', undefined, stat);
        state.failed = (state.failed ?? 0) + 1;
      }
    } finally {
      // Todo cambio local detectado cuenta como procesado al terminar, aunque se omita.
      ctx.addProgressDone(state);
    }
  }
}

/** Ruta y stat con los que se registra el fallo de un cambio local. */
function changeOutcome(change: LocalChange): { path: string; stat?: { size: number; mtime: number } } {
  if (change.kind === 'deleted') return { path: change.entry.path };
  if (change.kind === 'modified') return { path: change.entry.path, stat: { size: change.size, mtime: change.mtime } };
  return { path: change.path, stat: { size: change.size, mtime: change.mtime } };
}

function isBlockableDelete(change: LocalChange): change is DeletedChange {
  return change.kind === 'deleted' && change.entry.version > 0;
}

async function upload(
  ctx: EngineContext,
  state: CycleState,
  options: PushOptions,
  entry: IndexEntry,
  path: string,
  size: number,
  mtime: number,
  data?: Uint8Array,
): Promise<void> {
  const current = await ensureOpId(ctx, entry);
  const bytes = data ?? (await ctx.fs.read(path));
  const hash = await sha256Hex(bytes);
  if (hash !== current.hash && !(await ctx.transport.hasBlob(hash))) {
    await ctx.transport.putBlob(hash, bytes);
  }

  let result: WriteResult;
  try {
    result = await putFileWithBlobRetry(ctx, current, path, hash, size, mtime, bytes);
  } catch (error) {
    // El servidor no tiene ese id (vault recreado): se rehace la entrada como creación.
    if (error instanceof ServerError && error.status === 404 && error.code === 'file_not_found' && current.version > 0) {
      const recreated = await recreateEntry(ctx, current);
      await upload(ctx, state, options, recreated, path, size, mtime);
      return;
    }
    throw error;
  }

  if (result.ok) {
    await putEntry(ctx, {
      id: current.id,
      path,
      version: result.file.version,
      hash: result.file.hash,
      size,
      mtime,
      opId: undefined,
    });
    state.pushed += 1;
    const moved = current.path !== path;
    logTreatment(ctx, path, {
      action: moved ? 'moved' : 'uploaded',
      direction: 'up',
      path: moved ? current.path : path,
      to: moved ? path : undefined,
      bytes: size,
    });
    return;
  }

  state.had409 = true;
  if (result.reason === 'version_conflict') return;

  // path_conflict: si el ocupante ya está en el índice (o es la última ronda), apartamos el local.
  if (ctx.entries.has(result.current.id) || options.isLastRound) {
    const conflictPath = await conflictPathFor(ctx, path);
    await ctx.fs.move(path, conflictPath);
    await putEntry(ctx, { ...current, path: conflictPath });
    ctx.emit({ type: 'conflict', path, conflictPath });
    state.conflicts += 1;
    logTreatment(ctx, path, { action: 'conflict', direction: 'up', path, to: conflictPath });
  }
}

async function remove(
  ctx: EngineContext,
  state: CycleState,
  entry: IndexEntry,
  blockDeletes: boolean,
): Promise<void> {
  if (entry.version === 0) {
    await removeEntry(ctx, entry.id);
    return;
  }
  if (blockDeletes) return;

  const current = await ensureOpId(ctx, entry);
  let result: WriteResult;
  try {
    result = await ctx.transport.deleteFile(current.id, {
      opId: current.opId,
      baseVersion: current.version,
    });
  } catch (error) {
    // El servidor ya no tiene ese fichero: el borrado local ha llegado a su fin igual.
    if (error instanceof ServerError && error.status === 404 && error.code === 'file_not_found') {
      await removeEntry(ctx, current.id);
      logTreatment(ctx, entry.path, { action: 'deleted-remote', direction: 'up', path: entry.path });
      return;
    }
    throw error;
  }
  if (result.ok) {
    await removeEntry(ctx, current.id);
    logTreatment(ctx, entry.path, { action: 'deleted-remote', direction: 'up', path: entry.path });
    return;
  }
  state.had409 = true;
}

/** Rehace una entrada que el servidor ya no reconoce: id nuevo y subida como creación. */
async function recreateEntry(ctx: EngineContext, entry: EntryWithOp): Promise<EntryWithOp> {
  const recreated: EntryWithOp = { ...entry, id: ctx.newId(), version: 0, hash: '', opId: ctx.newId() };
  ctx.entries.delete(entry.id);
  ctx.entries.set(recreated.id, recreated);
  await ctx.commit({ remove: [entry.id], put: [recreated] });
  return recreated;
}

/** Sube el fichero; si el servidor dice que falta el blob, lo sube y reintenta una vez. */
async function putFileWithBlobRetry(
  ctx: EngineContext,
  entry: EntryWithOp,
  path: string,
  hash: string,
  size: number,
  mtime: number,
  data: Uint8Array,
): Promise<WriteResult> {
  const request = {
    opId: entry.opId,
    baseVersion: entry.version,
    path,
    hash,
    size,
    mtime,
  };
  try {
    return await ctx.transport.putFile(entry.id, request);
  } catch (error) {
    if (error instanceof ServerError && error.status === 412 && error.code === 'blob_missing') {
      await ctx.transport.putBlob(hash, data);
      return await ctx.transport.putFile(entry.id, request);
    }
    throw error;
  }
}

async function ensureOpId(ctx: EngineContext, entry: IndexEntry): Promise<EntryWithOp> {
  if (entry.opId !== undefined) return { ...entry, opId: entry.opId };
  const updated: EntryWithOp = { ...entry, opId: ctx.newId() };
  ctx.entries.set(updated.id, updated);
  await ctx.commit({ put: [updated] });
  return updated;
}
