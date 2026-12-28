// Documentos abiertos: carga, guardado al instante y cambios externos con fusión a tres bandas.
//

import type { Clock, FileStat } from '@codice/core';
import { decodeText, encodeText, mergeText } from '@codice/core';
import type { VaultHost } from '../platform.ts';
import { t } from '../i18n/index.ts';

/** Milisegundos de espera tras la última pulsación antes de escribir. */
export const SAVE_DELAY_MS = 300;

/** Milisegundos de espera antes de reintentar una escritura fallida. */
export const SAVE_RETRY_MS = 5000;

export interface OpenDocument {
  readonly path: string;
  /** Texto actual en memoria (lo que muestra el editor). */
  readonly text: string;
  /** true si hay texto sin escribir en disco. */
  readonly dirty: boolean;
}

export type DocumentEvent =
  /** El texto cambió por algo externo (otro dispositivo, otro programa): el editor debe aplicar `text`. */
  | { type: 'external'; path: string; text: string }
  /** Fusión no limpia con cambios pendientes: se conserva el texto local; aviso no bloqueante. */
  | { type: 'merge-conflict'; path: string }
  /** El fichero se movió; los oyentes cambian su ruta. */
  | { type: 'moved'; from: string; to: string }
  /** El fichero se borró fuera; el documento se cierra (sin escribir). */
  | { type: 'deleted'; path: string }
  /** Error al leer o escribir, con mensaje en castellano. */
  | { type: 'error'; path: string; message: string };

interface Doc {
  path: string;
  text: string;
  lastSaved: string;
  dirty: boolean;
  /** El fichero se borró fuera: no se vuelve a escribir aunque queden escrituras encoladas. */
  closed: boolean;
  refs: number;
  stat: FileStat | null;
  /** Cola de escrituras del documento: nunca hay dos en paralelo. */
  writes: Promise<void>;
  timer: unknown;
  retry: unknown;
}

/** El fichero no decodifica como UTF-8; no se puede editar como texto. */
export class NotTextError extends Error {
  constructor(path: string) {
    super(t('{path} no es texto UTF-8: ábrelo con otra aplicación.', { path }));
    this.name = 'NotTextError';
  }
}

function defaultClock(): Clock {
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fileName(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? path : path.slice(slash + 1);
}

/** Documentos abiertos de un vault, con guardado diferido y fusión de cambios externos. */
export class DocumentStore {
  private readonly host: VaultHost;
  private readonly clock: Clock;
  private readonly docs = new Map<string, Doc>();
  /** Aperturas en curso por ruta, para que dos `open` concurrentes compartan un solo documento. */
  private readonly opens = new Map<string, Promise<Doc>>();
  private readonly listeners = new Set<(event: DocumentEvent) => void>();

  constructor(host: VaultHost, clock?: Clock) {
    this.host = host;
    this.clock = clock ?? defaultClock();
  }

  /** Abre (o devuelve el ya abierto, con contador de referencias). Lanza FileNotFoundError; lanza NotTextError si no decodifica como UTF-8. */
  async open(path: string): Promise<OpenDocument> {
    const existing = this.docs.get(path);
    if (existing !== undefined) {
      existing.refs += 1;
      return snapshot(existing);
    }
    let pending = this.opens.get(path);
    if (pending === undefined) {
      pending = this.load(path);
      this.opens.set(path, pending);
    }
    const doc = await pending;
    doc.refs += 1;
    return snapshot(doc);
  }

  /** Lee el fichero y crea su documento en memoria; compartido por aperturas concurrentes. */
  private async load(path: string): Promise<Doc> {
    try {
      const text = decodeText(await this.host.read(path));
      if (text === null) throw new NotTextError(path);
      const doc: Doc = {
        path,
        text,
        lastSaved: text,
        dirty: false,
        closed: false,
        refs: 0,
        stat: null,
        writes: Promise.resolve(),
        timer: null,
        retry: null,
      };
      this.docs.set(path, doc);
      return doc;
    } finally {
      this.opens.delete(path);
    }
  }

  /** Resta una referencia; al llegar a 0 escribe lo pendiente y lo olvida. */
  async release(path: string): Promise<void> {
    const doc = this.docs.get(path);
    if (doc === undefined) return;
    doc.refs -= 1;
    if (doc.refs > 0) return;
    await this.flushDoc(doc);
    // Un `update` durante la escritura en vuelo deja texto nuevo: se escribe antes de olvidar.
    // Si el fichero se borró fuera o alguien volvió a abrirlo, se deja de escribir.
    while (!doc.closed && doc.dirty && doc.retry === null) {
      await this.flushDoc(doc);
    }
    if (doc.closed || doc.refs > 0) return;
    // Si sigue sucio es que falló la escritura: se conserva el documento y su reintento.
    if (doc.dirty) return;
    this.clearTimers(doc);
    this.docs.delete(doc.path);
  }

  get(path: string): OpenDocument | null {
    const doc = this.docs.get(path);
    return doc === undefined ? null : snapshot(doc);
  }

  /** El editor cambió el texto: programa la escritura a SAVE_DELAY_MS (reinicia el temporizador). */
  update(path: string, text: string): void {
    const doc = this.docs.get(path);
    if (doc === undefined) return;
    doc.text = text;
    doc.dirty = text !== doc.lastSaved;
    this.clearTimers(doc);
    if (!doc.dirty) return;
    doc.timer = this.clock.setTimeout(() => {
      doc.timer = null;
      void this.flushDoc(doc);
    }, SAVE_DELAY_MS);
  }

  /** Escribe ya lo pendiente de un documento (o de todos sin argumento). */
  async flush(path?: string): Promise<void> {
    if (path !== undefined) {
      const doc = this.docs.get(path);
      if (doc !== undefined) await this.flushDoc(doc);
      return;
    }
    await Promise.all([...this.docs.values()].map((doc) => this.flushDoc(doc)));
  }

  /** Cambia la ruta de un documento abierto tras un renombrado hecho desde la interfaz (sin releer). */
  rename(from: string, to: string): void {
    const doc = this.docs.get(from);
    if (doc === undefined) return;
    const occupant = this.docs.get(to);
    if (occupant !== undefined && occupant !== doc) {
      throw new Error(
        t('No se puede renombrar «{from}» a «{to}»: ya hay un documento abierto en esa ruta.', {
          from: fileName(from),
          to: fileName(to),
        }),
      );
    }
    if (from === to) return;
    this.docs.delete(from);
    doc.path = to;
    this.docs.set(to, doc);
  }

  /** Conecta con host.on: file-changed, external-change, file-moved, file-deleted. Devuelve la función que desconecta. */
  attach(): () => void {
    return this.host.on((event) => {
      if (event.type === 'file-changed' || event.type === 'external-change') {
        const doc = this.docs.get(event.path);
        if (doc !== undefined) void this.applyExternal(doc);
      } else if (event.type === 'file-moved') {
        this.applyMoved(event.from, event.to);
      } else if (event.type === 'file-deleted') {
        this.applyDeleted(event.path);
      }
    });
  }

  on(listener: (event: DocumentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Encola la escritura de lo pendiente; nunca hay dos escrituras a la vez. */
  private flushDoc(doc: Doc): Promise<void> {
    this.clearTimers(doc);
    if (!doc.dirty) return doc.writes;
    doc.writes = doc.writes.then(() => this.writeNow(doc));
    return doc.writes;
  }

  private async writeNow(doc: Doc): Promise<void> {
    if (doc.closed || !doc.dirty) return;
    const text = doc.text;
    try {
      doc.stat = await this.host.write(doc.path, encodeText(text));
      doc.lastSaved = text;
      doc.dirty = doc.text !== text;
      this.host.notifyLocalChange(doc.path);
      this.clearRetry(doc);
    } catch (error) {
      this.emit({
        type: 'error',
        path: doc.path,
        message: t(
          'No se ha podido guardar «{name}»: {detail}. Los cambios siguen en pantalla; se reintentará en {seconds} s.',
          { name: fileName(doc.path), detail: reasonOf(error), seconds: SAVE_RETRY_MS / 1000 },
        ),
      });
      this.scheduleRetry(doc);
      return;
    }
    this.ensurePendingWrite(doc);
  }

  /** Si el texto cambió mientras se escribía, deja programado un guardado más. */
  private ensurePendingWrite(doc: Doc): void {
    if (doc.closed || !doc.dirty || doc.timer !== null || doc.retry !== null) return;
    doc.timer = this.clock.setTimeout(() => {
      doc.timer = null;
      void this.flushDoc(doc);
    }, SAVE_DELAY_MS);
  }

  private scheduleRetry(doc: Doc): void {
    if (doc.retry !== null || doc.timer !== null) return;
    doc.retry = this.clock.setTimeout(() => {
      doc.retry = null;
      void this.flushDoc(doc).then(() => {
        // Si el reintento tuvo éxito, el documento ya no está en uso y no queda nada pendiente: se olvida.
        if (!doc.closed && doc.refs <= 0 && !doc.dirty) {
          this.docs.delete(doc.path);
        }
      });
    }, SAVE_RETRY_MS);
  }

  private async applyExternal(doc: Doc): Promise<void> {
    let next: string | null;
    try {
      next = decodeText(await this.host.read(doc.path));
    } catch (error) {
      this.emit({
        type: 'error',
        path: doc.path,
        message: t(
          'No se ha podido leer «{name}»: {detail}. Comprueba que el fichero existe y vuelve a intentarlo.',
          { name: fileName(doc.path), detail: reasonOf(error) },
        ),
      });
      return;
    }
    // Mientras se leía, el documento pudo cerrarse o dejar de estar abierto: no se aplica nada.
    if (doc.closed || this.docs.get(doc.path) !== doc) return;
    if (next === null) {
      this.emit({
        type: 'error',
        path: doc.path,
        message: t('{path} no es texto UTF-8: ábrelo con otra aplicación.', { path: doc.path }),
      });
      return;
    }
    if (next === doc.lastSaved || next === doc.text) return;
    if (!doc.dirty) {
      doc.text = next;
      doc.lastSaved = next;
      this.emit({ type: 'external', path: doc.path, text: next });
      return;
    }
    const merged = mergeText(doc.lastSaved, doc.text, next);
    if (merged.clean) {
      doc.text = merged.text;
      doc.lastSaved = next;
      doc.dirty = doc.text !== doc.lastSaved;
      this.emit({ type: 'external', path: doc.path, text: doc.text });
      return;
    }
    doc.lastSaved = next;
    doc.dirty = true;
    this.emit({ type: 'merge-conflict', path: doc.path });
  }

  private applyMoved(from: string, to: string): void {
    const doc = this.docs.get(from);
    if (doc === undefined) return;
    this.rename(from, to);
    this.emit({ type: 'moved', from, to });
  }

  private applyDeleted(path: string): void {
    const doc = this.docs.get(path);
    if (doc === undefined) return;
    doc.closed = true;
    // El fichero ya no existe: no queda nada que escribir ni reintentos que programar.
    doc.dirty = false;
    this.clearTimers(doc);
    this.docs.delete(path);
    this.emit({ type: 'deleted', path });
  }

  private clearTimers(doc: Doc): void {
    if (doc.timer !== null) {
      this.clock.clearTimeout(doc.timer);
      doc.timer = null;
    }
    this.clearRetry(doc);
  }

  private clearRetry(doc: Doc): void {
    if (doc.retry !== null) {
      this.clock.clearTimeout(doc.retry);
      doc.retry = null;
    }
  }

  private emit(event: DocumentEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

/** Vista viva de un documento: refleja el estado actual de la memoria del store. */
function snapshot(doc: Doc): OpenDocument {
  return {
    get path() {
      return doc.path;
    },
    get text() {
      return doc.text;
    },
    get dirty() {
      return doc.dirty;
    },
  };
}
