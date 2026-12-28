// Registro de sincronización en memoria con guardado diferido.
//

import type { SyncLogEntry } from '../types.ts';

/** Almacén donde el registro se persiste y del que se recupera al arrancar. */
export interface JournalStore {
  load(): Promise<SyncLogEntry[]>;
  save(entries: SyncLogEntry[]): Promise<void>;
}

export interface Journal {
  append(e: SyncLogEntry): void;
  entries(): SyncLogEntry[];
  flush(): Promise<void>;
  /** Resuelve cuando termina la carga inicial del almacén (con o sin error). */
  ready: Promise<void>;
}

/** Máximo de entradas conservadas: al pasarlo se descartan las más antiguas. */
export const DEFAULT_JOURNAL_LIMIT = 5000;
/** Espera tras un append antes de guardar: agrupa ráfagas en un solo save. */
export const DEFAULT_JOURNAL_SAVE_DELAY_MS = 2000;

interface JournalOptions {
  limit?: number;
  saveDelayMs?: number;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createJournal(store: JournalStore, opts: JournalOptions = {}): Journal {
  const limit = opts.limit ?? DEFAULT_JOURNAL_LIMIT;
  const saveDelayMs = opts.saveDelayMs ?? DEFAULT_JOURNAL_SAVE_DELAY_MS;

  let entries: SyncLogEntry[] = [];
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let dirty = false;
  /** Si no se pudo leer el registro guardado, mejor no escribirlo encima. */
  let loadFailed = false;

  function trim(): void {
    if (entries.length > limit) entries = entries.slice(entries.length - limit);
  }

  // Carga inicial: lo que ya estaba guardado queda por delante de lo añadido mientras cargaba.
  const ready: Promise<void> = store
    .load()
    .then((loaded) => {
      entries = [...loaded, ...entries];
      trim();
    })
    .catch((error: unknown) => {
      loadFailed = true;
      console.error(`No se pudo leer el registro de sincronización: ${toErrorMessage(error)}`);
    });

  // Serializa los guardados para que no se pisen entre sí.
  let queue: Promise<void> = Promise.resolve();

  function persist(): Promise<void> {
    queue = queue.then(async () => {
      await ready;
      if (loadFailed) return; // no machacar un registro que no se pudo leer
      if (!dirty) return;
      dirty = false;
      trim();
      const snapshot = entries.slice();
      try {
        await store.save(snapshot);
      } catch (error) {
        dirty = true; // la entrada sigue pendiente: se reintenta en el siguiente guardado
        console.error(`No se pudo guardar el registro de sincronización: ${toErrorMessage(error)}`);
      }
    });
    return queue;
  }

  function schedule(): void {
    if (timer !== null) return;
    timer = globalThis.setTimeout(() => {
      timer = null;
      void persist();
    }, saveDelayMs);
  }

  return {
    append(entry: SyncLogEntry): void {
      entries.push(entry);
      trim();
      dirty = true;
      schedule();
    },
    entries(): SyncLogEntry[] {
      return entries.slice();
    },
    ready,
    async flush(): Promise<void> {
      if (timer !== null) {
        globalThis.clearTimeout(timer);
        timer = null;
      }
      await ready;
      await persist();
    },
  };
}
