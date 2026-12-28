// Almacén local de contactos, cola de cambios y motor de sincronización.

import { join } from 'node:path';
import type { ContactFields, StoredContact } from '../model.ts';
import type { SourceError } from '../source.ts';
import type { ContactSource, RemoteBook } from '../source.ts';
import type { ContactConflict } from './cache.ts';
import { CacheStore, ConflictStore } from './cache.ts';
import { download } from './download.ts';
import type { PendingOp, QueuedOp } from './outbox.ts';
import { Outbox } from './outbox.ts';
import { upload } from './upload.ts';
import type { SyncContext } from './upload.ts';
import { t } from '../i18n/index.ts';

export interface BookConfig {
  id: string;
  accountId: string;
  remote: RemoteBook;
}

export interface SyncResult {
  changed: number;
  pushed: number;
  conflicts: number;
  error: SourceError | null;
}

type CreateOp = Extract<PendingOp, { kind: 'create' }>;
type UpdateOp = Extract<PendingOp, { kind: 'update' }>;

/** La operación tal como la expone la interfaz, sin los datos internos de la cola. */
function publicOp(op: QueuedOp): PendingOp {
  if (op.kind !== 'create') return op;
  const { knownIds: _knownIds, ...rest } = op;
  return rest;
}

export class ContactStore {
  private readonly cache: CacheStore;
  private readonly outbox: Outbox;
  private readonly conflictStore: ConflictStore;
  private readonly newId: () => string;
  private readonly now: () => number;
  private readonly bookLocks = new Map<string, Promise<void>>();

  private constructor(
    cache: CacheStore,
    outbox: Outbox,
    conflictStore: ConflictStore,
    newId: () => string,
    now: () => number,
  ) {
    this.cache = cache;
    this.outbox = outbox;
    this.conflictStore = conflictStore;
    this.newId = newId;
    this.now = now;
  }

  static async open(dir: string, newId: () => string, now: () => number): Promise<ContactStore> {
    const cache = await CacheStore.open(join(dir, 'books'));
    const outbox = await Outbox.open(join(dir, 'outbox.json'));
    const conflictStore = await ConflictStore.open(join(dir, 'conflicts.json'));
    return new ContactStore(cache, outbox, conflictStore, newId, now);
  }

  contacts(bookIds: readonly string[]): StoredContact[] {
    const result: StoredContact[] = [];
    for (const bookId of bookIds) {
      const cached = this.cache.get(bookId);
      const pending = this.outbox.list(bookId);
      const deleted = new Set<string>();
      const updates = new Map<string, ContactFields>();
      const creates: CreateOp[] = [];
      for (const op of pending) {
        if (op.kind === 'delete') deleted.add(op.remoteId);
        else if (op.kind === 'update') updates.set(op.remoteId, op.fields);
        else creates.push(op);
      }
      for (const contact of Object.values(cached.contacts)) {
        if (deleted.has(contact.remoteId)) continue;
        const copy = structuredClone(contact);
        const fields = updates.get(contact.remoteId);
        if (fields !== undefined) copy.fields = structuredClone(fields);
        result.push(copy);
      }
      for (const create of creates) {
        if (deleted.has(create.localId)) continue;
        const fields = updates.get(create.localId) ?? create.fields;
        result.push({
          bookId,
          remoteId: create.localId,
          version: null,
          raw: '',
          fields: structuredClone(fields),
          photo: null,
        });
      }
    }
    return result;
  }

  pending(): readonly PendingOp[] {
    return this.outbox.list().map(publicOp);
  }

  conflicts(): readonly ContactConflict[] {
    return this.conflictStore.list();
  }

  async create(bookId: string, fields: ContactFields): Promise<string> {
    const localId = this.newId();
    const op: CreateOp = {
      id: this.newId(),
      kind: 'create',
      bookId,
      localId,
      fields: structuredClone(fields),
      sent: null,
      attempts: 0,
      lastError: null,
    };
    await this.outbox.enqueue({ ...op, knownIds: [] });
    return localId;
  }

  async update(bookId: string, remoteId: string, fields: ContactFields): Promise<void> {
    const visible = this.visibleContact(bookId, remoteId);
    if (visible === undefined) {
      throw new Error(t('No existe el contacto {remoteId} en la libreta {bookId}.', { remoteId, bookId }));
    }
    const op: UpdateOp = {
      id: this.newId(),
      kind: 'update',
      bookId,
      remoteId,
      base: structuredClone(visible.fields),
      fields: structuredClone(fields),
      sent: null,
      attempts: 0,
      lastError: null,
      force: false,
    };
    await this.outbox.enqueue(op);
  }

  async remove(bookId: string, remoteId: string): Promise<void> {
    const isCreate = this.outbox.findCreate(bookId, remoteId) !== undefined;
    if (!isCreate && this.visibleContact(bookId, remoteId) === undefined) {
      throw new Error(t('No existe el contacto {remoteId} en la libreta {bookId}.', { remoteId, bookId }));
    }
    await this.outbox.enqueue({
      id: this.newId(),
      kind: 'delete',
      bookId,
      remoteId,
      version: this.cache.get(bookId).contacts[remoteId]?.version ?? null,
      attempts: 0,
      lastError: null,
    });
  }

  async reapplyConflict(id: string): Promise<void> {
    const conflict = this.conflictStore.list().find((item) => item.id === id);
    if (conflict === undefined) throw new Error(t('No existe el conflicto {id}.', { id }));
    const { bookId, remoteId, base, localFields } = conflict;
    const cached = this.cache.get(bookId).contacts[remoteId];
    // Un alta usa el id del conflicto como localId: así repetir tras un corte no la duplica.
    if (this.outbox.findCreate(bookId, id) === undefined) {
      if (cached === undefined && this.outbox.findCreate(bookId, remoteId) === undefined) {
        await this.outbox.enqueue({
          id: this.newId(),
          kind: 'create',
          bookId,
          localId: id,
          fields: localFields,
          sent: null,
          knownIds: [],
          attempts: 0,
          lastError: null,
        });
      } else {
        await this.outbox.enqueue({
          id: this.newId(),
          kind: 'update',
          bookId,
          remoteId,
          base,
          fields: localFields,
          sent: null,
          attempts: 0,
          lastError: null,
          force: true,
        });
      }
    }
    await this.conflictStore.remove(id);
  }

  async dismissConflict(id: string): Promise<void> {
    const removed = await this.conflictStore.remove(id);
    if (!removed) throw new Error(t('No existe el conflicto {id}.', { id }));
  }

  removeBook(bookId: string): Promise<void> {
    return this.withBookLock(bookId, async () => {
      await this.cache.drop(bookId);
      await this.outbox.removeBook(bookId);
      await this.conflictStore.removeBook(bookId);
    });
  }

  /** Primero sube, después baja. Nunca lanza SourceError: va en el resultado. */
  sync(book: BookConfig, source: ContactSource): Promise<SyncResult> {
    return this.withBookLock(book.id, () => this.runSync(book, source));
  }

  /** Ejecuta `task` cuando termine lo que ya esté en curso sobre esa libreta. */
  private withBookLock<T>(bookId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.bookLocks.get(bookId) ?? Promise.resolve();
    const run = previous.then(task);
    const tail = run.then(() => undefined, () => undefined);
    this.bookLocks.set(bookId, tail);
    void tail.then(() => {
      if (this.bookLocks.get(bookId) === tail) this.bookLocks.delete(bookId);
    });
    return run;
  }

  private visibleContact(bookId: string, remoteId: string): StoredContact | undefined {
    return this.contacts([bookId]).find((contact) => contact.remoteId === remoteId);
  }

  private async runSync(book: BookConfig, source: ContactSource): Promise<SyncResult> {
    const result: SyncResult = { changed: 0, pushed: 0, conflicts: 0, error: null };
    const ctx: SyncContext = {
      cache: this.cache,
      outbox: this.outbox,
      conflicts: this.conflictStore,
      book,
      source,
      newId: this.newId,
      now: this.now,
      result,
    };
    const stopped = await upload(ctx) ?? await download(ctx);
    // La subida puede dejar un error sin detener la ronda (un borrado descartado).
    result.error = stopped ?? result.error;
    return result;
  }
}
