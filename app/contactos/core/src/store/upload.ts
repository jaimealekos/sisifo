// Subida de la cola de cambios. Orden siempre: servidor → copia local → quitar de la cola.

import type { ContactFields, StoredContact } from '../model.ts';
import { visibleName } from '../person.ts';
import { rebaseFields } from '../rebase.ts';
import { SourceError } from '../source.ts';
import type { ContactSource } from '../source.ts';
import type { CacheStore, ConflictStore } from './cache.ts';
import { sameFields, sameStoredFields } from './compare.ts';
import type { Outbox, PendingOp, QueuedCreate } from './outbox.ts';
import type { BookConfig, SyncResult } from './sync.ts';
import { t } from '../i18n/index.ts';

export interface SyncContext {
  cache: CacheStore;
  outbox: Outbox;
  conflicts: ConflictStore;
  book: BookConfig;
  source: ContactSource;
  newId: () => string;
  now: () => number;
  result: SyncResult;
}

type UpdateOp = Extract<PendingOp, { kind: 'update' }>;
type DeleteOp = Extract<PendingOp, { kind: 'delete' }>;
type RemoteContact = Omit<StoredContact, 'bookId'>;

/** Fallos propios de una operación: se anotan y la ronda sigue. El resto la detiene. */
const OPERATION_ERRORS: readonly string[] = ['protocol', 'forbidden', 'conflict', 'notFound'];

export function errorOf(error: unknown): SourceError {
  if (error instanceof SourceError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new SourceError('protocol', message);
}

export async function upload(ctx: SyncContext): Promise<SourceError | null> {
  for (const snapshot of ctx.outbox.list(ctx.book.id)) {
    const op = ctx.outbox.find(snapshot.id);
    if (op === undefined || op.lastError !== null) continue;
    // Lo que apunta a un alta sin subir espera a que tenga remoteId.
    if (op.kind !== 'create' && ctx.outbox.findCreate(op.bookId, op.remoteId) !== undefined) continue;
    ctx.outbox.beginSend(op.id);
    try {
      let error: SourceError | null;
      if (op.kind === 'create') error = await processCreate(ctx, op);
      else if (op.kind === 'update') error = await processUpdate(ctx, op);
      else error = await processDelete(ctx, op);
      if (error !== null) return error;
    } finally {
      ctx.outbox.release(op.id);
    }
  }
  return null;
}

async function fail(ctx: SyncContext, opId: string, caught: unknown): Promise<SourceError | null> {
  const error = errorOf(caught);
  const ownError = OPERATION_ERRORS.includes(error.kind);
  await ctx.outbox.fail(opId, ownError ? error.message : null);
  return ownError ? null : error;
}

async function processCreate(ctx: SyncContext, op: QueuedCreate): Promise<SourceError | null> {
  const { cache, outbox, book, source } = ctx;
  if (op.attempts > 0) {
    let found: RemoteContact | null;
    try {
      found = await findCreated(ctx, op);
    } catch (caught) {
      return fail(ctx, op.id, caught);
    }
    if (found !== null) {
      await adoptCreated(ctx, op, found, op.sent ?? op.fields);
      return null;
    }
  }
  if (outbox.hasDelete(book.id, op.localId)) {
    await outbox.discardCreate(op.id);
    return null;
  }
  await outbox.startCreateAttempt(op.id, Object.keys(cache.get(book.id).contacts));
  let created: RemoteContact;
  try {
    created = await source.create(book.remote, op.fields);
  } catch (caught) {
    return fail(ctx, op.id, caught);
  }
  await adoptCreated(ctx, op, created, op.fields);
  return null;
}

/** El alta ya está en el servidor; lo editado después de enviarla queda como `update`. */
async function adoptCreated(
  ctx: SyncContext,
  op: QueuedCreate,
  contact: RemoteContact,
  sent: ContactFields,
): Promise<void> {
  const { cache, outbox, book } = ctx;
  await cache.putContact(book.id, { ...contact, bookId: book.id });
  const edited = !outbox.hasDelete(book.id, op.localId)
    // En crudo: lo que el servicio no guarde debe llegar a la fuente para que avise.
    && !sameFields(sent, op.fields);
  const followUp: UpdateOp | null = edited
    ? {
      id: ctx.newId(),
      kind: 'update',
      bookId: book.id,
      remoteId: contact.remoteId,
      base: sent,
      fields: op.fields,
      sent: null,
      attempts: 0,
      lastError: null,
      force: false,
    }
    : null;
  await outbox.completeCreate(op.id, contact.remoteId, contact.version, followUp);
  ctx.result.pushed += 1;
}

/** Busca un alta que pudo llegar al servidor sin que se supiera. */
async function findCreated(ctx: SyncContext, op: QueuedCreate): Promise<RemoteContact | null> {
  const { book, source } = ctx;
  const sent = op.sent ?? op.fields;
  const known = new Set(op.knownIds);
  const versions = await source.listVersions(book.remote);
  const candidates = [...versions.keys()].filter((remoteId) => !known.has(remoteId));
  if (candidates.length === 0) return null;
  const fetched = await source.fetch(book.remote, candidates);
  return fetched.find((contact) => sameStoredFields(source, book.remote, contact.fields, sent)) ?? null;
}

async function processUpdate(ctx: SyncContext, op: UpdateOp): Promise<SourceError | null> {
  const cached = ctx.cache.get(ctx.book.id).contacts[op.remoteId];
  // Sin copia local no hay `current` coherente que enviar.
  if (cached === undefined) return updateWithoutCopy(ctx, op);
  const { bookId: _bookId, ...current } = cached;
  return sendUpdate(ctx, op, current);
}

/** Traslada y envía; si la fuente rechaza la versión, relee y lo intenta una vez más. */
async function sendUpdate(ctx: SyncContext, op: UpdateOp, cached: RemoteContact): Promise<SourceError | null> {
  let current = cached;
  for (let retried = false; ; retried = true) {
    const { base, fields, clashes } = transfer(ctx, op, current.fields);
    if (clashes.length > 0 && !op.force) {
      await fileConflict(ctx, op, base, retried ? current : undefined);
      return null;
    }
    await ctx.outbox.startUpdateAttempt(op.id, fields);
    const outcome = await trySend(ctx, op, current, fields);
    // Fuera de `trySend`: un fallo al escribir en disco no es un rechazo de la fuente.
    if (!(outcome instanceof SourceError)) {
      await finishUpdate(ctx, op, outcome);
      return null;
    }
    const rejection = outcome;
    if (rejection.kind !== 'conflict' && rejection.kind !== 'notFound') return fail(ctx, op.id, rejection);
    let server: RemoteContact | null;
    try {
      server = await fetchContact(ctx, op.remoteId);
    } catch (caught) {
      return fail(ctx, op.id, caught);
    }
    if (server === null) {
      await resolveMissing(ctx, op, base);
    } else if (isApplied(ctx, op.base, fields, server.fields)) {
      await finishUpdate(ctx, op, server);
    } else if (retried || rejection.kind === 'notFound') {
      await fileConflict(ctx, op, base, server);
    } else {
      current = server;
      continue;
    }
    return null;
  }
}

/** El contacto actualizado, o el rechazo de la fuente. */
async function trySend(
  ctx: SyncContext,
  op: UpdateOp,
  current: RemoteContact,
  fields: ContactFields,
): Promise<RemoteContact | SourceError> {
  try {
    return await ctx.source.update(ctx.book.remote, current, fields, op.force ? { force: true } : undefined);
  } catch (caught) {
    return errorOf(caught);
  }
}

/**
 * Lo que hay que enviar sobre `latest`. Si `latest` ya tiene lo del envío anterior (respuesta perdida),
 * ese envío es la base. Los campos van en crudo; `storedFields` solo decide los choques.
 */
function transfer(ctx: SyncContext, op: UpdateOp, latest: ContactFields) {
  const stored = (fields: ContactFields) => ctx.source.storedFields(ctx.book.remote, fields);
  const base = op.sent !== null && isApplied(ctx, op.base, op.sent, latest) ? op.sent : op.base;
  return {
    base,
    fields: rebaseFields(base, op.fields, latest).fields,
    clashes: rebaseFields(stored(base), stored(op.fields), stored(latest)).clashes,
  };
}

/** `latest` tiene lo enviado, y lo enviado cambiaba algo que el servicio guarda. */
function isApplied(ctx: SyncContext, base: ContactFields, sent: ContactFields, latest: ContactFields): boolean {
  const { book, source } = ctx;
  return sameStoredFields(source, book.remote, latest, sent)
    && !sameStoredFields(source, book.remote, base, sent);
}

/** Contacto borrado o libreta local perdida: se resuelve como un rechazo, sin llamar a `update`. */
async function updateWithoutCopy(ctx: SyncContext, op: UpdateOp): Promise<SourceError | null> {
  let server: RemoteContact | null;
  try {
    server = await fetchContact(ctx, op.remoteId);
  } catch (caught) {
    return fail(ctx, op.id, caught);
  }
  if (server === null) await resolveMissing(ctx, op, op.base);
  else if (isApplied(ctx, op.base, op.fields, server.fields)) await finishUpdate(ctx, op, server);
  else await fileConflict(ctx, op, op.base, server);
  return null;
}

/** El contacto ya no existe en el servidor. */
async function resolveMissing(ctx: SyncContext, op: UpdateOp, base: ContactFields): Promise<void> {
  if (!op.force) {
    await fileConflict(ctx, op, base, null);
    return;
  }
  // Reaplicar sobre un contacto que ya no existe: se sube como alta en la ronda siguiente.
  await ctx.cache.removeContact(ctx.book.id, op.remoteId);
  await ctx.outbox.replaceWithCreate(op.id);
}

async function finishUpdate(ctx: SyncContext, op: UpdateOp, contact: RemoteContact): Promise<void> {
  await ctx.cache.putContact(ctx.book.id, { ...contact, bookId: ctx.book.id });
  await ctx.outbox.completeUpdate(op.id, contact.version);
  ctx.result.pushed += 1;
}

/**
 * Aparta la edición: conflicto → copia local → quitar de la cola.
 * `server` es lo que hay en el servidor (null: ya no existe); sin él, la copia local se queda como está.
 */
async function fileConflict(
  ctx: SyncContext,
  op: UpdateOp,
  base: ContactFields,
  server?: RemoteContact | null,
): Promise<void> {
  const { cache, outbox, book } = ctx;
  await ctx.conflicts.add({
    id: ctx.newId(),
    bookId: book.id,
    remoteId: op.remoteId,
    name: visibleName(op.fields),
    base,
    localFields: op.fields,
    at: ctx.now(),
  });
  if (server === null) await cache.removeContact(book.id, op.remoteId);
  else if (server !== undefined) await cache.putContact(book.id, { ...server, bookId: book.id });
  await outbox.remove(op.id);
  ctx.result.conflicts += 1;
}

async function fetchContact(ctx: SyncContext, remoteId: string): Promise<RemoteContact | null> {
  const { book, source } = ctx;
  const versions = await source.listVersions(book.remote);
  if (!versions.has(remoteId)) return null;
  const fetched = await source.fetch(book.remote, [remoteId]);
  const contact = fetched.find((candidate) => candidate.remoteId === remoteId);
  // Listado pero no devuelto: no está borrado.
  if (contact === undefined) {
    throw new SourceError('protocol', t('El servidor lista el contacto {remoteId} pero no lo devuelve.', { remoteId }));
  }
  return contact;
}

async function processDelete(ctx: SyncContext, op: DeleteOp): Promise<SourceError | null> {
  const { cache, outbox, book, source } = ctx;
  await outbox.startAttempt(op.id);
  try {
    await source.remove(book.remote, op.remoteId, op.version);
  } catch (caught) {
    const error = errorOf(caught);
    // Un borrado en conflicto o rechazado se descarta: manda el servidor y el contacto vuelve a verse.
    if (error.kind === 'conflict' || error.kind === 'forbidden' || error.kind === 'protocol') {
      await outbox.remove(op.id);
      if (error.kind !== 'conflict') ctx.result.error = error;
      return null;
    }
    // notFound: ya estaba borrado en el servidor, se da por hecho.
    if (error.kind !== 'notFound') return fail(ctx, op.id, error);
  }
  await cache.removeContact(book.id, op.remoteId);
  await outbox.completeDelete(op.id);
  ctx.result.pushed += 1;
  return null;
}
