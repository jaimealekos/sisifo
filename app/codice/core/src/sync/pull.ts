// Fase de bajada del motor: aplica los cambios del servidor al vault local.
//, sección «Bajada (pull)».

import type { FileStat, IndexEntry, RemoteFile } from '../types.ts';
import { FileNotFoundError } from '../errors.ts';
import { sha256Hex } from '../hash.ts';
import { decodeText, encodeText, isMergeablePath, mergeJson, mergeText } from '../merge/index.ts';
import { pathKey, splitPath } from '../paths/paths.ts';
import type { CycleState, EngineContext } from './engine.ts';
import {
  conflictPathFor,
  isAbortError,
  log,
  logTreatment,
  putEntry,
  recordFailure,
  removeEntry,
} from './entries.ts';

const EMPTY = new Uint8Array(0);

type LocalState = 'absent' | 'same' | 'changed';

interface LocalObservation {
  state: LocalState;
  stat: FileStat | null;
  data: Uint8Array | null;
}

/**
 * Aplica todos los cambios pendientes del servidor, página a página.
 * Si una escritura se descarta porque el fichero cambió entre medias, el cursor
 * no avanza más allá de ese cambio para reevaluarlo en el siguiente ciclo.
 * Si un cambio no se puede aplicar, el resto de la página (y de las siguientes)
 * se aplica igual, pero el cursor confirmado no pasa del seq anterior al primer
 * fallo del ciclo: así, tras reiniciar, se vuelve a bajar (sin depender de memoria).
 */
export async function pull(ctx: EngineContext, state: CycleState): Promise<void> {
  let firstPage = true;
  let fetchFrom = ctx.getCursor();
  /** Seq del primer cambio no aplicado; el cursor nunca pasa de `firstFailureSeq - 1`. */
  let firstFailureSeq: number | null = null;
  for (;;) {
    const page = await ctx.transport.getChanges(fetchFrom, ctx.config.changesPageSize);
    if (firstPage && page.head < ctx.getCursor()) {
      await resetIndex(ctx, state);
      return;
    }
    if (firstPage) ctx.addProgressTotal(state, page.head - ctx.getCursor());
    firstPage = false;

    let lastSeq = fetchFrom;
    let skipped = false;
    for (const remote of page.changes) {
      try {
        if (isWaitingFailure(ctx, remote)) {
          firstFailureSeq = minSeq(firstFailureSeq, remote.seq);
          continue;
        }
        let applied: boolean;
        try {
          applied = await applyChange(ctx, state, remote);
        } catch (error) {
          // Un fallo de un cambio no tumba la página: se anota y se sigue con el resto.
          if (isAbortError(error)) throw error;
          recordFailure(ctx, remote.path, error, 'down', remote.id);
          state.failed = (state.failed ?? 0) + 1;
          firstFailureSeq = minSeq(firstFailureSeq, remote.seq);
          lastSeq = remote.seq;
          continue;
        }
        if (!applied) {
          skipped = true;
          break;
        }
        lastSeq = remote.seq;
      } finally {
        // Todo cambio visitado cuenta como procesado al terminar, se aplique, se descarte o falle.
        ctx.addProgressDone(state);
      }
    }

    fetchFrom = page.seq;
    const limit = firstFailureSeq === null ? Number.POSITIVE_INFINITY : firstFailureSeq - 1;
    const cursorAfterPage = skipped ? Math.min(lastSeq, limit) : Math.min(fetchFrom, limit);
    await ctx.commit({ cursor: cursorAfterPage });
    if (skipped || !page.more) break;
  }
}

function minSeq(current: number | null, seq: number): number {
  return current === null ? seq : Math.min(current, seq);
}

/** true si ese cambio tiene un fallo de bajada en espera: no se aplica, pero frena el cursor. */
function isWaitingFailure(ctx: EngineContext, remote: RemoteFile): boolean {
  const failure = ctx.failures.get(remote.path);
  return failure !== undefined && failure.direction === 'down' && ctx.clock.now() < failure.nextAt;
}

/**
 * El servidor perdió o recreó el vault (head por detrás del cursor): emite `reset`,
 * confirma primero el índice vacío y el cursor 0, y solo después limpia memoria.
 * Relanza el ciclo como un primer enlace. No borra nada local.
 */
async function resetIndex(ctx: EngineContext, state: CycleState): Promise<void> {
  const ids = [...ctx.entries.keys()];
  await ctx.commit({ remove: ids, cursor: 0 });
  ctx.entries.clear();
  ctx.failures.clear();
  state.reset = true;
  ctx.beginWork();
  log(ctx, {
    action: 'reset',
    direction: 'none',
    detail: 'El servidor no reconoce el estado de este dispositivo; se vuelve a comparar todo',
  });
  ctx.markRerun();
}

/** Devuelve false si la escritura se descartó por un cambio local concurrente. */
async function applyChange(ctx: EngineContext, state: CycleState, remote: RemoteFile): Promise<boolean> {
  const entry = ctx.entries.get(remote.id);
  if (entry === undefined) return applyWithoutEntry(ctx, state, remote);
  if (remote.version <= entry.version) return true; // B: eco o ya aplicado

  const observation = await observe(ctx, entry);
  if (observation.state === 'same') return applySame(ctx, state, remote, entry, observation);
  if (observation.state === 'absent') return applyAbsent(ctx, state, remote, entry);
  return applyChanged(ctx, state, remote, entry, observation);
}

/** Estado local de una entrada: ausente, igual (sin leer si size/mtime cuadran) o cambiado. */
async function observe(ctx: EngineContext, entry: IndexEntry): Promise<LocalObservation> {
  const stat = await ctx.fs.stat(entry.path);
  if (stat === null) return { state: 'absent', stat: null, data: null };
  if (entry.version > 0 && stat.size === entry.size && stat.mtime === entry.mtime) {
    return { state: 'same', stat, data: null };
  }
  let data: Uint8Array;
  try {
    data = await ctx.fs.read(entry.path);
  } catch (error) {
    if (error instanceof FileNotFoundError) return { state: 'absent', stat: null, data: null };
    throw error;
  }
  const hash = await sha256Hex(data);
  const same = entry.version > 0 && hash === entry.hash;
  return { state: same ? 'same' : 'changed', stat, data };
}

/** A. Sin entrada en el índice. */
async function applyWithoutEntry(ctx: EngineContext, state: CycleState, remote: RemoteFile): Promise<boolean> {
  if (remote.deleted) return true; // A.1

  const key = pathKey(remote.path);
  const found = await findPathByKey(ctx, key);
  if (found === null) return downloadNew(ctx, state, remote);

  const claimer = findEntryByKey(ctx, key);
  if (claimer !== undefined && claimer.id !== remote.id) {
    await apartEntry(ctx, claimer, remote.path); // A.4
    return downloadNew(ctx, state, remote);
  }
  return mergeLocalFile(ctx, state, remote, found); // A.3
}

/** A.3: hay un fichero local nuevo en la clave de ruta de `remote`. */
async function mergeLocalFile(ctx: EngineContext, state: CycleState, remote: RemoteFile, found: string): Promise<boolean> {
  const statAtRead = await ctx.fs.stat(found);
  const localBytes = await ctx.fs.read(found);
  if ((await sha256Hex(localBytes)) === remote.hash) {
    const stat = statAtRead ?? { size: localBytes.length, mtime: 0 };
    await putEntry(ctx, {
      id: remote.id,
      path: remote.path,
      version: remote.version,
      hash: remote.hash,
      size: stat.size,
      mtime: stat.mtime,
    });
    return true;
  }

  const remoteBytes = await ctx.transport.getBlob(remote.hash);
  const localText = isMergeablePath(found) ? decodeText(localBytes) : null;
  const remoteText = isMergeablePath(remote.path) ? decodeText(remoteBytes) : null;
  if (localText !== null && remoteText !== null) {
    const merged = mergeFor(remote.path, '', localText, remoteText);
    if (merged.clean) return writeLocalMerge(ctx, state, remote, found, statAtRead, encodeText(merged.text));
  }
  return conflictLocalFile(ctx, state, remote, found, remoteBytes);
}

async function writeLocalMerge(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  found: string,
  statAtRead: FileStat | null,
  data: Uint8Array,
): Promise<boolean> {
  if (found !== remote.path) {
    const moved = await ctx.fs.move(found, remote.path);
    if (!sameStat(moved, statAtRead)) {
      ctx.markRerun();
      return false;
    }
  }
  const stat = await guardedWrite(ctx, remote.path, data, statAtRead);
  if (stat === null) return false;
  await putEntry(ctx, {
    id: remote.id,
    path: remote.path,
    version: remote.version,
    hash: remote.hash,
    size: 0,
    mtime: 0,
  });
  ctx.emit({ type: 'file-changed', path: remote.path });
  state.pulled += 1;
  logTreatment(ctx, remote.path, { action: 'merged', direction: 'down', path: remote.path, bytes: data.length });
  return true;
}

async function conflictLocalFile(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  found: string,
  remoteBytes: Uint8Array,
): Promise<boolean> {
  const conflictPath = await conflictPathFor(ctx, remote.path);
  await ctx.fs.move(found, conflictPath);
  const stat = await guardedWrite(ctx, remote.path, remoteBytes, null);
  if (stat === null) return false;
  await putEntry(ctx, {
    id: remote.id,
    path: remote.path,
    version: remote.version,
    hash: remote.hash,
    size: stat.size,
    mtime: stat.mtime,
  });
  ctx.emit({ type: 'conflict', path: remote.path, conflictPath });
  state.conflicts += 1;
  logTreatment(ctx, remote.path, { action: 'conflict', direction: 'down', path: remote.path, to: conflictPath });
  return true;
}

/** A.2: descarga el blob y crea el fichero y su entrada. */
async function downloadNew(ctx: EngineContext, state: CycleState, remote: RemoteFile): Promise<boolean> {
  const data = await ctx.transport.getBlob(remote.hash);
  const stat = await guardedWrite(ctx, remote.path, data, null);
  if (stat === null) return false;
  await putEntry(ctx, {
    id: remote.id,
    path: remote.path,
    version: remote.version,
    hash: remote.hash,
    size: stat.size,
    mtime: stat.mtime,
  });
  ctx.emit({ type: 'file-changed', path: remote.path });
  state.pulled += 1;
  logTreatment(ctx, remote.path, { action: 'downloaded', direction: 'down', path: remote.path, bytes: data.length });
  return true;
}

/** C. Con entrada y estado local igual. */
async function applySame(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  entry: IndexEntry,
  observation: LocalObservation,
): Promise<boolean> {
  if (remote.deleted) {
    const current = await ctx.fs.stat(entry.path);
    if (!sameStat(current, observation.stat)) {
      ctx.markRerun();
      return false;
    }
    await ctx.fs.trash(entry.path);
    await removeEntry(ctx, entry.id);
    ctx.emit({ type: 'file-deleted', path: entry.path });
    state.pulled += 1;
    logTreatment(ctx, entry.path, { action: 'deleted-local', direction: 'down', path: entry.path });
    return true;
  }

  let path = entry.path;
  let stat = observation.stat;
  if (remote.path !== entry.path) {
    await clearOccupant(ctx, remote.path, entry.path);
    const moved = await ctx.fs.move(entry.path, remote.path);
    path = remote.path;
    ctx.emit({ type: 'file-moved', from: entry.path, to: remote.path });
    if (!sameStat(moved, observation.stat)) return discardMoved(ctx, entry, path);
    stat = moved;
    logTreatment(ctx, remote.path, { action: 'moved', direction: 'down', path: entry.path, to: remote.path });
  }

  if (remote.hash !== entry.hash) {
    const data = await ctx.transport.getBlob(remote.hash);
    const written = await guardedWrite(ctx, path, data, stat);
    if (written === null) return false;
    stat = written;
    ctx.emit({ type: 'file-changed', path });
    state.pulled += 1;
    logTreatment(ctx, path, { action: 'downloaded', direction: 'down', path, bytes: data.length });
  }

  await putEntry(ctx, {
    path,
    id: entry.id,
    version: remote.version,
    hash: remote.hash,
    size: stat?.size ?? 0,
    mtime: stat?.mtime ?? 0,
  });
  return true;
}

/** D. Con entrada y estado local ausente (borrado local aún sin subir). */
async function applyAbsent(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  entry: IndexEntry,
): Promise<boolean> {
  if (remote.deleted) {
    await removeEntry(ctx, entry.id);
    return true;
  }
  const data = await ctx.transport.getBlob(remote.hash);
  const stat = await guardedWrite(ctx, remote.path, data, null);
  if (stat === null) return false;
  await putEntry(ctx, {
    id: entry.id,
    path: remote.path,
    version: remote.version,
    hash: remote.hash,
    size: stat.size,
    mtime: stat.mtime,
  });
  ctx.emit({ type: 'file-changed', path: remote.path });
  state.pulled += 1;
  logTreatment(ctx, remote.path, { action: 'downloaded', direction: 'down', path: remote.path, bytes: data.length });
  return true;
}

/** E. Con entrada y estado local cambiado. */
async function applyChanged(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  entry: IndexEntry,
  observation: LocalObservation,
): Promise<boolean> {
  if (remote.deleted) {
    // E.1: la edición local gana; el push lo resucitará sobre la lápida.
    await putEntry(ctx, { ...entry, version: remote.version });
    return true;
  }

  const baseBytes = entry.version === 0 ? EMPTY : await ctx.transport.getBlob(entry.hash);
  const remoteBytes = await ctx.transport.getBlob(remote.hash);
  const localBytes = observation.data ?? (await ctx.fs.read(entry.path));
  const finalPath = remote.path; // En estado cambiado la ruta local no se movió.
  await clearOccupant(ctx, finalPath, entry.path);

  const baseText = decodeText(baseBytes);
  const localText = decodeText(localBytes);
  const remoteText = decodeText(remoteBytes);
  if (isMergeablePath(finalPath) && baseText !== null && localText !== null && remoteText !== null) {
    const merged = mergeFor(finalPath, baseText, localText, remoteText);
    if (merged.clean) {
      return writeRemoteMerge(ctx, state, remote, entry, observation, finalPath, encodeText(merged.text));
    }
  }
  if ((await sha256Hex(localBytes)) === remote.hash) {
    return adoptRemote(ctx, remote, entry, observation, finalPath);
  }
  return writeConflict(ctx, state, remote, entry, observation, finalPath, remoteBytes, localBytes);
}

async function writeRemoteMerge(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  entry: IndexEntry,
  observation: LocalObservation,
  finalPath: string,
  data: Uint8Array,
): Promise<boolean> {
  if (finalPath !== entry.path && !(await moveEntry(ctx, entry, finalPath, observation.stat))) return false;
  const stat = await guardedWrite(ctx, finalPath, data, observation.stat);
  if (stat === null) {
    if (finalPath !== entry.path) await discardEntryPath(ctx, entry, finalPath);
    return false;
  }
  await putEntry(ctx, {
    id: entry.id,
    path: finalPath,
    version: remote.version,
    hash: remote.hash,
    size: 0,
    mtime: 0,
  });
  ctx.emit({ type: 'file-changed', path: finalPath });
  state.pulled += 1;
  logTreatment(ctx, finalPath, { action: 'merged', direction: 'down', path: finalPath, bytes: data.length });
  return true;
}

async function adoptRemote(
  ctx: EngineContext,
  remote: RemoteFile,
  entry: IndexEntry,
  observation: LocalObservation,
  finalPath: string,
): Promise<boolean> {
  if (finalPath !== entry.path && !(await moveEntry(ctx, entry, finalPath, observation.stat))) return false;
  await putEntry(ctx, {
    id: entry.id,
    path: finalPath,
    version: remote.version,
    hash: remote.hash,
    size: observation.stat?.size ?? 0,
    mtime: observation.stat?.mtime ?? 0,
  });
  return true;
}

async function writeConflict(
  ctx: EngineContext,
  state: CycleState,
  remote: RemoteFile,
  entry: IndexEntry,
  observation: LocalObservation,
  finalPath: string,
  remoteBytes: Uint8Array,
  localBytes: Uint8Array,
): Promise<boolean> {
  const conflictPath = await conflictPathFor(ctx, finalPath);
  if (finalPath !== entry.path && !(await moveEntry(ctx, entry, finalPath, observation.stat))) return false;
  const stat = await guardedWrite(ctx, finalPath, remoteBytes, observation.stat);
  if (stat === null) {
    if (finalPath !== entry.path) await discardEntryPath(ctx, entry, finalPath);
    return false;
  }
  await ctx.fs.write(conflictPath, localBytes);
  await putEntry(ctx, {
    id: entry.id,
    path: finalPath,
    version: remote.version,
    hash: remote.hash,
    size: stat.size,
    mtime: stat.mtime,
  });
  ctx.emit({ type: 'conflict', path: finalPath, conflictPath });
  state.conflicts += 1;
  logTreatment(ctx, finalPath, { action: 'conflict', direction: 'down', path: finalPath, to: conflictPath });
  return true;
}

/** Mueve el fichero de la entrada; false si cambió durante el movimiento (guarda la ruta nueva). */
async function moveEntry(
  ctx: EngineContext,
  entry: IndexEntry,
  path: string,
  expected: FileStat | null,
): Promise<boolean> {
  const moved = await ctx.fs.move(entry.path, path);
  if (sameStat(moved, expected)) return true;
  await discardMoved(ctx, entry, path);
  return false;
}

/** Persiste la entrada con la ruta nueva y size/mtime 0 para forzar el reescaneo. */
async function discardMoved(ctx: EngineContext, entry: IndexEntry, path: string): Promise<boolean> {
  await discardEntryPath(ctx, entry, path);
  ctx.markRerun();
  return false;
}

async function discardEntryPath(ctx: EngineContext, entry: IndexEntry, path: string): Promise<void> {
  await putEntry(ctx, { id: entry.id, path, version: entry.version, hash: entry.hash, size: 0, mtime: 0 });
}

function mergeFor(path: string, base: string, local: string, remote: string): { clean: boolean; text: string } {
  return splitPath(path).ext === 'json' ? mergeJson(base, local, remote) : mergeText(base, local, remote);
}

/** Aparta el fichero de una entrada a una copia de conflicto y actualiza su ruta. */
async function apartEntry(ctx: EngineContext, entry: IndexEntry, requestedPath: string): Promise<void> {
  const conflictPath = await conflictPathFor(ctx, entry.path);
  await ctx.fs.move(entry.path, conflictPath);
  await putEntry(ctx, { ...entry, path: conflictPath, opId: undefined });
  ctx.emit({ type: 'conflict', path: requestedPath, conflictPath });
  logTreatment(ctx, entry.path, { action: 'conflict', direction: 'down', path: entry.path, to: conflictPath });
}

/** Aparta el fichero que ocupe `path` (distinto de `exclude`) para dejar la ruta libre. */
async function clearOccupant(ctx: EngineContext, path: string, exclude: string): Promise<void> {
  const key = pathKey(path);
  const other = await findOtherAt(ctx, key, exclude);
  if (other === null) return;
  const claimer = findEntryAtOther(ctx, key, exclude);
  if (claimer !== undefined) {
    if ((await ctx.fs.stat(claimer.path)) !== null) {
      await apartEntry(ctx, claimer, path);
      return;
    }
    await removeEntry(ctx, claimer.id);
  }
  const conflictPath = await conflictPathFor(ctx, other);
  await ctx.fs.move(other, conflictPath);
  ctx.emit({ type: 'conflict', path: other, conflictPath });
  logTreatment(ctx, other, { action: 'conflict', direction: 'down', path: other, to: conflictPath });
}

function findEntryAtOther(ctx: EngineContext, key: string, exclude: string): IndexEntry | undefined {
  for (const entry of ctx.entries.values()) {
    if (pathKey(entry.path) === key && entry.path !== exclude) return entry;
  }
  return undefined;
}

/** Escribe solo si el fichero no cambió desde la observación; si cambió, marca rerun. */
async function guardedWrite(
  ctx: EngineContext,
  path: string,
  data: Uint8Array,
  expected: FileStat | null,
): Promise<FileStat | null> {
  const current = await ctx.fs.stat(path);
  if (!sameStat(current, expected)) {
    ctx.markRerun();
    return null;
  }
  return ctx.fs.write(path, data);
}

function sameStat(a: FileStat | null, b: FileStat | null): boolean {
  if (a === null || b === null) return a === b;
  return a.size === b.size && a.mtime === b.mtime;
}

async function findPathByKey(ctx: EngineContext, key: string): Promise<string | null> {
  for (const path of (await ctx.fs.list()).keys()) {
    if (pathKey(path) === key) return path;
  }
  return null;
}

async function findOtherAt(ctx: EngineContext, key: string, exclude: string): Promise<string | null> {
  for (const path of (await ctx.fs.list()).keys()) {
    if (path !== exclude && pathKey(path) === key) return path;
  }
  return null;
}

function findEntryByKey(ctx: EngineContext, key: string): IndexEntry | undefined {
  for (const entry of ctx.entries.values()) {
    if (pathKey(entry.path) === key) return entry;
  }
  return undefined;
}
