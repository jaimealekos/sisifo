// Cola persistente de cambios pendientes (outbox) en un único JSON.

import type { ContactFields } from '../model.ts';
import { loadJson, quarantineFile, writeAtomic } from './atomic.ts';
import { isContactFields, isRecord } from './cache.ts';
import { t } from '../i18n/index.ts';

export type PendingOp =
  | {
    id: string;
    kind: 'create';
    bookId: string;
    localId: string;
    fields: ContactFields;
    sent: ContactFields | null;
    attempts: number;
    lastError: string | null;
  }
  | {
    id: string;
    kind: 'update';
    bookId: string;
    remoteId: string;
    base: ContactFields;
    fields: ContactFields;
    sent: ContactFields | null;
    attempts: number;
    lastError: string | null;
    force: boolean;
  }
  | {
    id: string;
    kind: 'delete';
    bookId: string;
    remoteId: string;
    version: string | null;
    attempts: number;
    lastError: string | null;
  };

/** Alta en cola: además de lo público, los contactos que ya estaban en la copia local al enviarla. */
export type QueuedCreate = Extract<PendingOp, { kind: 'create' }> & { knownIds: string[] };

export type QueuedOp = Exclude<PendingOp, { kind: 'create' }> | QueuedCreate;

/** Contacto al que se refiere una operación. */
function targetOf(op: QueuedOp): string {
  return op.kind === 'create' ? op.localId : op.remoteId;
}

function concerns(op: QueuedOp, bookId: string, target: string): boolean {
  return op.bookId === bookId && targetOf(op) === target;
}

function normalizeOp(value: unknown): QueuedOp | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string'
    || typeof value.bookId !== 'string'
    || typeof value.attempts !== 'number'
    || !(value.lastError === null || typeof value.lastError === 'string')
  ) {
    return null;
  }
  if (
    value.kind === 'create'
    && typeof value.localId === 'string'
    && isContactFields(value.fields)
    && (value.sent === null || isContactFields(value.sent))
    && Array.isArray(value.knownIds) && value.knownIds.every((id) => typeof id === 'string')
  ) {
    return {
      id: value.id,
      kind: 'create',
      bookId: value.bookId,
      localId: value.localId,
      fields: value.fields,
      sent: value.sent,
      knownIds: value.knownIds,
      attempts: value.attempts,
      lastError: value.lastError,
    };
  }
  if (
    value.kind === 'update'
    && typeof value.remoteId === 'string'
    && isContactFields(value.base)
    && isContactFields(value.fields)
    && (value.sent === null || isContactFields(value.sent))
    && typeof value.force === 'boolean'
  ) {
    return {
      id: value.id,
      kind: 'update',
      bookId: value.bookId,
      remoteId: value.remoteId,
      base: value.base,
      fields: value.fields,
      sent: value.sent,
      attempts: value.attempts,
      lastError: value.lastError,
      force: value.force,
    };
  }
  if (
    value.kind === 'delete'
    && typeof value.remoteId === 'string'
    && (value.version === null || typeof value.version === 'string')
  ) {
    return {
      id: value.id,
      kind: 'delete',
      bookId: value.bookId,
      remoteId: value.remoteId,
      version: value.version,
      attempts: value.attempts,
      lastError: value.lastError,
    };
  }
  return null;
}

export class Outbox {
  private readonly file: string;
  private readonly ops: QueuedOp[];
  /** Ids de operaciones en vuelo; solo en memoria (tras reiniciar nada está en vuelo). */
  private readonly inFlight = new Set<string>();

  private constructor(file: string, ops: QueuedOp[]) {
    this.file = file;
    this.ops = ops;
  }

  static async open(file: string): Promise<Outbox> {
    const result = await loadJson(file);
    if (result.status === 'corrupt') {
      console.warn(`Cola de cambios dañada en ${file}: se ha apartado y se arranca vacía.`);
      return new Outbox(file, []);
    }
    if (result.status === 'absent') return new Outbox(file, []);
    if (!Array.isArray(result.value)) {
      await quarantineFile(file);
      console.warn(`Cola de cambios con formato inesperado en ${file}: se ha apartado y se arranca vacía.`);
      return new Outbox(file, []);
    }
    const ops: QueuedOp[] = [];
    for (const raw of result.value) {
      const op = normalizeOp(raw);
      if (op === null) {
        await quarantineFile(file);
        console.warn(`Cola de cambios dañada en ${file}: se ha apartado y se arranca vacía.`);
        return new Outbox(file, []);
      }
      ops.push(op);
    }
    return new Outbox(file, ops);
  }

  /** Operaciones en orden de llegada; solo las de la libreta si se indica. */
  list(bookId?: string): QueuedOp[] {
    const selected = bookId === undefined
      ? this.ops
      : this.ops.filter((op) => op.bookId === bookId);
    return structuredClone(selected);
  }

  find(id: string): QueuedOp | undefined {
    return structuredClone(this.ops.find((op) => op.id === id));
  }

  findCreate(bookId: string, localId: string): QueuedCreate | undefined {
    return structuredClone(this.createFor(bookId, localId));
  }

  hasDelete(bookId: string, target: string): boolean {
    return this.ops.some((op) => op.kind === 'delete' && concerns(op, bookId, target));
  }

  hasPending(bookId: string, target: string): boolean {
    return this.ops.some((op) => concerns(op, bookId, target));
  }

  /** Marca una op «en vuelo»; mientras tanto no se fusiona. */
  beginSend(id: string): void {
    this.inFlight.add(id);
  }

  release(id: string): void {
    this.inFlight.delete(id);
  }

  /** Anota el intento antes de llamar al servidor. */
  async startAttempt(id: string): Promise<void> {
    this.require(id).attempts += 1;
    await this.persist();
  }

  /** Anota el intento de una edición con lo que se envía. */
  async startUpdateAttempt(id: string, sent: ContactFields): Promise<void> {
    const op = this.require(id);
    if (op.kind !== 'update') throw new Error(t('La operación {id} no es una edición.', { id }));
    op.attempts += 1;
    op.sent = structuredClone(sent);
    await this.persist();
  }

  /** Anota el intento de un alta con lo que se envía y lo que ya había en la copia local. */
  async startCreateAttempt(id: string, knownIds: string[]): Promise<void> {
    const op = this.require(id);
    if (op.kind !== 'create') throw new Error(t('La operación {id} no es un alta.', { id }));
    op.attempts += 1;
    op.sent = structuredClone(op.fields);
    op.knownIds = knownIds;
    await this.persist();
  }

  /**
   * Fallo del envío: las ediciones hechas en vuelo se funden en la operación.
   * `message` es el error propio de la operación; null si el fallo detiene la ronda.
   */
  async fail(id: string, message: string | null): Promise<void> {
    const op = this.require(id);
    const absorbed = this.absorbUpdates(op);
    if (!absorbed && message === null) return;
    // Si se ha vuelto a editar, se reintenta.
    op.lastError = absorbed ? null : message;
    await this.persist();
  }

  /** Encola una operación fundiéndola con la pendiente que corresponda. */
  async enqueue(incoming: QueuedOp): Promise<void> {
    const op = structuredClone(incoming);
    if (op.kind === 'update') this.mergeUpdate(op);
    else if (op.kind === 'delete') this.mergeDelete(op);
    else this.ops.push(op);
    await this.persist();
  }

  /** Quita una operación terminada o descartada. */
  async remove(id: string): Promise<void> {
    const index = this.ops.findIndex((op) => op.id === id);
    if (index === -1) return;
    this.ops.splice(index, 1);
    await this.persist();
  }

  /** Quita una edición subida y pasa la versión nueva a los borrados del mismo contacto. */
  async completeUpdate(id: string, version: string | null): Promise<void> {
    const done = this.require(id);
    this.ops.splice(this.ops.indexOf(done), 1);
    for (const op of this.ops) {
      if (op.kind === 'delete' && concerns(op, done.bookId, targetOf(done))) op.version = version;
    }
    await this.persist();
  }

  /** Quita un borrado hecho y las ediciones que quedaran del mismo contacto. */
  async completeDelete(id: string): Promise<void> {
    const done = this.require(id);
    this.ops.splice(this.ops.indexOf(done), 1);
    this.drop((op) => op.kind === 'update' && concerns(op, done.bookId, targetOf(done)));
    await this.persist();
  }

  /**
   * Cambia un alta subida por su `followUp` (si lo hay) y reapunta al `remoteId`
   * real las operaciones encoladas que usaban su `localId`.
   */
  async completeCreate(
    id: string,
    remoteId: string,
    version: string | null,
    followUp: QueuedOp | null,
  ): Promise<void> {
    const create = this.require(id);
    const localId = targetOf(create);
    this.ops.splice(this.ops.indexOf(create), 1, ...(followUp === null ? [] : [followUp]));
    for (const op of this.ops) {
      if (op.kind === 'create' || !concerns(op, create.bookId, localId)) continue;
      op.remoteId = remoteId;
      if (op.kind === 'delete' && op.version === null) op.version = version;
    }
    await this.persist();
  }

  /** Quita un alta que no llegó al servidor y que el usuario ya ha borrado. */
  async discardCreate(id: string): Promise<void> {
    const create = this.require(id);
    this.drop((op) => concerns(op, create.bookId, targetOf(create)));
    await this.persist();
  }

  /** Convierte una edición de un contacto que ya no existe en un alta con su mismo id. */
  async replaceWithCreate(id: string): Promise<void> {
    const update = this.require(id);
    if (update.kind !== 'update') throw new Error(t('La operación {id} no es una edición.', { id }));
    const create: QueuedCreate = {
      id: update.id,
      kind: 'create',
      bookId: update.bookId,
      localId: update.remoteId,
      fields: update.fields,
      sent: null,
      knownIds: [],
      attempts: 0,
      lastError: null,
    };
    this.ops.splice(this.ops.indexOf(update), 1, create);
    this.absorbUpdates(create);
    await this.persist();
  }

  async removeBook(bookId: string): Promise<void> {
    if (!this.ops.some((op) => op.bookId === bookId)) return;
    this.drop((op) => op.bookId === bookId);
    await this.persist();
  }

  private require(id: string): QueuedOp {
    const op = this.ops.find((candidate) => candidate.id === id);
    if (op === undefined) throw new Error(t('No existe la operación {id} en la cola.', { id }));
    return op;
  }

  private createFor(bookId: string, localId: string): QueuedCreate | undefined {
    return this.ops.find(
      (op): op is QueuedCreate => op.kind === 'create' && concerns(op, bookId, localId),
    );
  }

  private drop(matches: (op: QueuedOp) => boolean): void {
    this.ops.splice(0, this.ops.length, ...this.ops.filter((op) => !matches(op)));
  }

  /** Funde en `op` las ediciones posteriores del mismo contacto. */
  private absorbUpdates(op: QueuedOp): boolean {
    if (op.kind === 'delete') return false;
    const later = this.ops
      .slice(this.ops.indexOf(op) + 1)
      .filter((other) => other.kind === 'update' && concerns(other, op.bookId, targetOf(op)));
    for (const edit of later) {
      if (edit.kind !== 'update') continue;
      op.fields = edit.fields;
      if (op.kind === 'update') op.force ||= edit.force;
    }
    this.drop((other) => later.includes(other));
    return later.length > 0;
  }

  /** La edición va a la última operación del contacto que no esté en vuelo. */
  private mergeUpdate(op: Extract<QueuedOp, { kind: 'update' }>): void {
    const target = this.ops.findLast(
      (queued) => queued.kind !== 'delete'
        && !this.inFlight.has(queued.id)
        && concerns(queued, op.bookId, op.remoteId),
    );
    if (target === undefined || target.kind === 'delete') {
      this.ops.push(op);
      return;
    }
    target.fields = op.fields;
    target.lastError = null;
    if (target.kind === 'update') target.force ||= op.force;
  }

  /** Un alta que nunca se envió se anula; si pudo llegar, el borrado la buscará. */
  private mergeDelete(op: Extract<QueuedOp, { kind: 'delete' }>): void {
    const create = this.createFor(op.bookId, op.remoteId);
    if (create !== undefined && create.attempts === 0 && !this.inFlight.has(create.id)) {
      this.drop((queued) => concerns(queued, op.bookId, op.remoteId));
      return;
    }
    if (create !== undefined) create.lastError = null;
    this.drop((queued) => queued.kind === 'update'
      && !this.inFlight.has(queued.id)
      && concerns(queued, op.bookId, op.remoteId));
    if (!this.hasDelete(op.bookId, op.remoteId)) this.ops.push(op);
  }

  private persist(): Promise<void> {
    return writeAtomic(this.file, JSON.stringify(this.ops));
  }
}
