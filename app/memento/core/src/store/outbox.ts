// Cola persistente de cambios pendientes (outbox) en un único JSON.

import { loadJson, quarantineFile, writeAtomic } from './atomic.ts';

export type OutboxOp =
  | { id: string; kind: 'put'; calendarId: string; href: string; ics: string; baseEtag: string | null; title: string; createdAt: number; attempts: number; lastError: string | null; force: boolean }
  | { id: string; kind: 'delete'; calendarId: string; href: string; baseEtag: string | null; title: string; createdAt: number; attempts: number; lastError: string | null; force: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasCommonFields(op: Record<string, unknown>): boolean {
  return typeof op.id === 'string'
    && typeof op.calendarId === 'string'
    && typeof op.href === 'string'
    && (op.baseEtag === null || typeof op.baseEtag === 'string')
    && typeof op.title === 'string'
    && typeof op.createdAt === 'number'
    && typeof op.attempts === 'number'
    && (op.lastError === null || typeof op.lastError === 'string')
    && typeof op.force === 'boolean';
}

function isOutboxOp(value: unknown): value is OutboxOp {
  if (!isRecord(value) || !hasCommonFields(value)) return false;
  if (value.kind === 'put') return typeof value.ics === 'string';
  return value.kind === 'delete';
}

/**
 * Combina una operación ya encolada con otra nueva para el mismo calendarId y href.
 * Devuelve `null` cuando ambas se anulan (una creación seguida de borrado).
 */
function mergeOps(queued: OutboxOp, incoming: OutboxOp): OutboxOp | null {
  const force = queued.force || incoming.force;
  if (queued.kind === 'put' && incoming.kind === 'put') {
    return { ...queued, ics: incoming.ics, title: incoming.title, force };
  }
  if (queued.kind === 'put' && incoming.kind === 'delete') {
    if (queued.baseEtag === null) return null; // la creación nunca llegó al servidor
    return {
      id: queued.id,
      kind: 'delete',
      calendarId: queued.calendarId,
      href: queued.href,
      baseEtag: queued.baseEtag,
      title: incoming.title,
      createdAt: queued.createdAt,
      attempts: queued.attempts,
      lastError: queued.lastError,
      force,
    };
  }
  if (queued.kind === 'delete' && incoming.kind === 'put') {
    return {
      id: queued.id,
      kind: 'put',
      calendarId: queued.calendarId,
      href: queued.href,
      ics: incoming.ics,
      baseEtag: queued.baseEtag,
      title: incoming.title,
      createdAt: queued.createdAt,
      attempts: queued.attempts,
      lastError: queued.lastError,
      force,
    };
  }
  // delete + delete: un solo borrado (idempotente)
  return { ...queued, title: incoming.title, force };
}

export class Outbox {
  private readonly file: string;
  private readonly ops: OutboxOp[];
  /** Ids de operaciones en vuelo; solo en memoria (tras reiniciar nada está en vuelo). */
  private readonly inFlight = new Set<string>();

  private constructor(file: string, ops: OutboxOp[]) {
    this.file = file;
    this.ops = ops;
  }

  static async open(file: string): Promise<Outbox> {
    const result = await loadJson(file);
    if (result.status === 'corrupt') {
      console.error(`Outbox dañada en ${file}: se ha apartado y se arranca vacía.`);
      return new Outbox(file, []);
    }
    if (result.status === 'absent') return new Outbox(file, []);
    if (!Array.isArray(result.value)) {
      await quarantineFile(file);
      console.error(`Outbox con formato inesperado en ${file}: se ha apartado y se arranca vacía.`);
      return new Outbox(file, []);
    }
    const ops = result.value.filter(isOutboxOp);
    const discarded = result.value.length - ops.length;
    if (discarded > 0) {
      console.error(`Outbox en ${file}: se descartan ${discarded} operación(es) con formato inválido.`);
    }
    return new Outbox(file, ops);
  }

  /** Operaciones en orden de llegada; solo las del calendario si se indica. */
  list(calendarId?: string): OutboxOp[] {
    return calendarId === undefined
      ? [...this.ops]
      : this.ops.filter((op) => op.calendarId === calendarId);
  }

  /**
   * Marca una op como «en vuelo» y devuelve una copia. Mientras esté en vuelo,
   * `enqueue` no la fusiona: encola una op nueva detrás para no pisar el envío.
   */
  beginSend(id: string): OutboxOp {
    const op = this.ops.find((candidate) => candidate.id === id);
    if (op === undefined) throw new Error(`No existe la operación ${id} en la outbox.`);
    this.inFlight.add(id);
    return { ...op };
  }

  /** Encola una operación, fusionándola con la última pendiente y no en vuelo del mismo recurso. */
  async enqueue(op: OutboxOp): Promise<void> {
    await this.enqueueAll([op]);
  }

  /** Encola varias operaciones, en orden y con una sola escritura. */
  async enqueueAll(ops: readonly OutboxOp[]): Promise<void> {
    for (const op of ops) this.#merge(op);
    await this.persist();
  }

  #merge(op: OutboxOp): void {
    const index = this.ops.findLastIndex(
      (queued) => !this.inFlight.has(queued.id)
        && queued.calendarId === op.calendarId
        && queued.href === op.href,
    );
    if (index === -1) {
      this.ops.push(op);
    } else {
      const merged = mergeOps(this.ops[index]!, op);
      if (merged === null) this.ops.splice(index, 1);
      else this.ops[index] = merged;
    }
  }

  /**
   * Cierra un envío correcto: quita la op enviada y propaga su etag resultante a
   * las ops siguientes del mismo recurso para que se apliquen ya sobre la versión nueva.
   */
  async completeSend(id: string, newEtag: string | null): Promise<void> {
    const index = this.ops.findIndex((op) => op.id === id);
    this.inFlight.delete(id);
    if (index === -1) return;
    const sent = this.ops.splice(index, 1)[0]!;
    for (let i = index; i < this.ops.length; i += 1) {
      const following = this.ops[i]!;
      if (following.calendarId === sent.calendarId && following.href === sent.href) {
        following.baseEtag = newEtag;
      }
    }
    await this.persist();
  }

  /**
   * Descarta una op rechazada por el servidor (conflicto o sin permiso) sin
   * propagar ningún etag: las ops siguientes del mismo recurso conservan su
   * `baseEtag` (un delete posterior no se vuelve incondicional).
   */
  async dropSend(id: string): Promise<void> {
    await this.remove(id);
  }

  /**
   * Cancela un envío (fallo de red o error): quita la marca de en vuelo sin borrar
   * la op; si hay una op siguiente del mismo recurso, se fusionan como siempre.
   */
  async abortSend(id: string): Promise<void> {
    const index = this.ops.findIndex((op) => op.id === id);
    this.inFlight.delete(id);
    if (index === -1) return;
    const queued = this.ops[index]!;
    const nextIndex = this.ops.findIndex(
      (op, i) => i > index && op.calendarId === queued.calendarId && op.href === queued.href,
    );
    if (nextIndex === -1) return;
    const merged = mergeOps(queued, this.ops[nextIndex]!);
    this.ops.splice(nextIndex, 1);
    if (merged === null) this.ops.splice(index, 1);
    else this.ops[index] = merged;
    await this.persist();
  }

  async remove(id: string): Promise<void> {
    const index = this.ops.findIndex((op) => op.id === id);
    this.inFlight.delete(id);
    if (index === -1) return;
    this.ops.splice(index, 1);
    await this.persist();
  }

  /** Anota un fallo: suma un intento y guarda el último error. */
  async markFailed(id: string, error: string): Promise<void> {
    const op = this.ops.find((candidate) => candidate.id === id);
    if (op === undefined) return;
    op.attempts += 1;
    op.lastError = error;
    await this.persist();
  }

  hasPending(calendarId: string, href: string): boolean {
    return this.ops.some((op) => op.calendarId === calendarId && op.href === href);
  }

  size(): number {
    return this.ops.length;
  }

  private persist(): Promise<void> {
    return writeAtomic(this.file, JSON.stringify(this.ops));
  }
}
