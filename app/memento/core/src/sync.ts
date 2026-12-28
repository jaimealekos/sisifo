// Motor de sincronización: sube la cola pendiente y baja los cambios del servidor.

import { t } from './i18n/index.ts';
import { DavError, type CollectionInfo } from './dav/index.ts';
import type { CalendarConfig, Conflict, StoredResource, SyncError } from './model.ts';
import type { Provider } from './providers.ts';
import type { CacheStore, Outbox, OutboxOp } from './store/index.ts';

export interface SyncDeps {
  cache: CacheStore;
  outbox: Outbox;
  providerFor(cal: CalendarConfig): Provider; // puede lanzar DavError 'auth' si falta el secreto
  now(): number;
  newId(): string;
}

export interface CalendarSyncResult {
  calendarId: string;
  changed: boolean; // la caché cambió
  info: { displayName: string | null; color: string | null; readOnly: boolean } | null; // null si no se pudo leer
  errors: SyncError[];
  conflicts: Conflict[]; // conflictos nuevos de esta ronda
}

export interface SyncReport {
  results: CalendarSyncResult[];
  offline: boolean; // todos los fallos fueron de red
}

const DEFAULT_CONCURRENCY = 3;

/**
 * Tiempo en que un recurso recién subido por PUT no se borra de la caché aunque
 * el listado del servidor aún no lo incluya: Zoho indexa con retraso las
 * consultas calendar-query. Pasado este plazo, su ausencia cuenta como borrado.
 */
const UPLOAD_GRACE_MS = 5 * 60 * 1000;

/** Convierte cualquier excepción en un SyncError; `notFound`/`conflict` no existen en el modelo. */
function syncErrorOf(calendarId: string, error: unknown): SyncError {
  if (error instanceof DavError) {
    const kind = error.kind === 'notFound' || error.kind === 'conflict' ? 'protocol' : error.kind;
    return { calendarId, kind, message: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { calendarId, kind: 'protocol', message };
}

function uploadKey(calendarId: string, href: string): string {
  return `${calendarId}
${href}`;
}

function infoOf(info: CollectionInfo): NonNullable<CalendarSyncResult['info']> {
  return { displayName: info.displayName, color: info.color, readOnly: info.readOnly };
}

export class SyncEngine {
  readonly #deps: SyncDeps;
  #running: Promise<SyncReport> | null = null;
  /** Instante del último PUT con éxito de cada recurso (clave `calendarId` + href), solo en memoria. */
  readonly #uploadedAt = new Map<string, number>();

  constructor(deps: SyncDeps) {
    this.#deps = deps;
  }

  isRunning(): boolean {
    return this.#running !== null;
  }

  /**
   * Refleja en la caché el resultado de un PUT ya enviado. Si queda una op
   * pendiente del mismo recurso, solo actualiza el etag para no pisar la edición
   * local (la caché ya la refleja); si la siguiente es un delete, no toca la caché
   * (la edición local ya la vació).
   */
  async #storePutResult(
    calendarId: string,
    op: Extract<OutboxOp, { kind: 'put' }>,
    etag: string,
  ): Promise<void> {
    const following = this.#deps.outbox.list(calendarId).find((pending) => pending.href === op.href);
    if (following === undefined) {
      await this.#deps.cache.putResource(calendarId, { href: op.href, etag, ics: op.ics });
      return;
    }
    if (following.kind === 'put') {
      const current = this.#deps.cache.get(calendarId).resources[op.href];
      if (current !== undefined) await this.#deps.cache.putResource(calendarId, { ...current, etag });
    }
  }

  async syncCalendar(cal: CalendarConfig): Promise<CalendarSyncResult> {
    const errors: SyncError[] = [];
    const conflicts: Conflict[] = [];
    let changed = false;
    let mustDownload = false;
    let info: CalendarSyncResult['info'] = null;

    let provider: Provider;
    try {
      provider = this.#deps.providerFor(cal);
    } catch (error) {
      errors.push(syncErrorOf(cal.id, error));
      return { calendarId: cal.id, changed, info, errors, conflicts };
    }

    // 1. Subida de la cola pendiente, en orden de llegada. Cada op se marca en
    // vuelo antes del await para que una edición concurrente no se fusione con ella.
    for (const queued of this.#deps.outbox.list(cal.id)) {
      // Otra vuelta pudo fusionar esta op con una anterior (por ejemplo, tras un
      // fallo): si ya no está en la cola, se salta sin lanzar.
      if (!this.#deps.outbox.list(cal.id).some((pending) => pending.id === queued.id)) continue;
      const op = this.#deps.outbox.beginSend(queued.id);
      try {
        if (op.kind === 'put') {
          const etag = await provider.put(op.href, op.ics, op.baseEtag, { force: op.force });
          this.#uploadedAt.set(uploadKey(cal.id, op.href), this.#deps.now());
          await this.#deps.outbox.completeSend(op.id, etag ?? '');
          await this.#storePutResult(cal.id, op, etag ?? '');
        } else {
          await provider.remove(op.href, op.force ? null : op.baseEtag);
          this.#uploadedAt.delete(uploadKey(cal.id, op.href));
          await this.#deps.cache.removeResource(cal.id, op.href);
          await this.#deps.outbox.completeSend(op.id, null);
        }
        changed = true;
        mustDownload = true;
      } catch (error) {
        if (error instanceof DavError && error.kind === 'conflict') {
          await this.#deps.outbox.dropSend(op.id);
          conflicts.push({
            id: this.#deps.newId(),
            calendarId: cal.id,
            href: op.href,
            title: op.title,
            localIcs: op.kind === 'put' ? op.ics : null,
            at: this.#deps.now(),
          });
          // Se quita de la caché para que la bajada traiga la versión del servidor.
          await this.#deps.cache.removeResource(cal.id, op.href);
          changed = true;
          mustDownload = true;
        } else if (error instanceof DavError && error.kind === 'forbidden') {
          await this.#deps.outbox.dropSend(op.id);
          await this.#deps.cache.removeResource(cal.id, op.href);
          errors.push({
            calendarId: cal.id,
            kind: 'forbidden',
            message: t('No tienes permiso para cambiar «{title}» en este calendario; se ha descartado el cambio.', {
              title: op.title,
            }),
          });
          changed = true;
          mustDownload = true;
        } else {
          const syncError = syncErrorOf(cal.id, error);
          errors.push(syncError);
          await this.#deps.outbox.abortSend(op.id);
          if (syncError.kind === 'auth') {
            return { calendarId: cal.id, changed, info, errors, conflicts };
          }
          await this.#deps.outbox.markFailed(op.id, syncError.message);
          if (syncError.kind === 'network') {
            return { calendarId: cal.id, changed, info, errors, conflicts };
          }
        }
      }
    }

    // 2. Bajada: metadatos y atajo por ctag.
    let collection: CollectionInfo;
    try {
      collection = await provider.info();
    } catch (error) {
      errors.push(syncErrorOf(cal.id, error));
      return { calendarId: cal.id, changed, info, errors, conflicts };
    }
    info = infoOf(collection);

    const cached = this.#deps.cache.get(cal.id);
    if (!mustDownload && collection.ctag !== null && collection.ctag === cached.ctag) {
      return { calendarId: cal.id, changed, info, errors, conflicts };
    }

    let etags: Map<string, string>;
    try {
      etags = await provider.listEtags();
    } catch (error) {
      errors.push(syncErrorOf(cal.id, error));
      return { calendarId: cal.id, changed, info, errors, conflicts };
    }

    // 3. Diferencias por etag; los hrefs con op pendiente no se tocan.
    const resources: Record<string, StoredResource> = { ...cached.resources };
    const toFetch: string[] = [];
    for (const [href, etag] of etags) {
      this.#uploadedAt.delete(uploadKey(cal.id, href)); // ya indexado: no hace falta gracia
      if (this.#deps.outbox.hasPending(cal.id, href)) continue;
      const existing = resources[href];
      if (existing === undefined || existing.etag !== etag) toFetch.push(href);
    }
    let awaitingIndex = false; // hay recursos subidos que el listado aún no incluye
    for (const href of Object.keys(resources)) {
      if (etags.has(href)) continue;
      if (this.#deps.outbox.hasPending(cal.id, href)) continue;
      const key = uploadKey(cal.id, href);
      const uploadedAt = this.#uploadedAt.get(key);
      if (uploadedAt !== undefined) {
        if (this.#deps.now() - uploadedAt < UPLOAD_GRACE_MS) {
          awaitingIndex = true;
          continue;
        }
        this.#uploadedAt.delete(key);
      }
      delete resources[href];
      changed = true;
    }

    if (toFetch.length > 0) {
      let fetched: StoredResource[];
      try {
        fetched = await provider.fetch(toFetch);
      } catch (error) {
        errors.push(syncErrorOf(cal.id, error));
        return { calendarId: cal.id, changed, info, errors, conflicts };
      }
      const returned = new Set<string>();
      for (const resource of fetched) {
        returned.add(resource.href);
        resources[resource.href] = resource;
        changed = true;
      }
      // Listado por el servidor pero ausente en el multiget (404): se borra.
      for (const href of toFetch) {
        if (returned.has(href)) continue;
        if (href in resources) {
          delete resources[href];
          changed = true;
        }
      }
    }

    // 4. Una sola escritura con el ctag nuevo; solo cuenta como cambio si el
    // ctag o los recursos difieren de lo que ya había. Con recursos en gracia se
    // guarda ctag null para que la siguiente sincronización vuelva a listar.
    const storedCtag = awaitingIndex ? null : collection.ctag;
    await this.#deps.cache.replace({
      calendarId: cal.id,
      ctag: storedCtag,
      syncedAt: this.#deps.now(),
      resources,
    });
    if (storedCtag !== cached.ctag) changed = true;
    return { calendarId: cal.id, changed, info, errors, conflicts };
  }

  syncAll(cals: CalendarConfig[], concurrency = DEFAULT_CONCURRENCY): Promise<SyncReport> {
    if (this.#running !== null) return this.#running;
    const running = this.#runAll(cals, concurrency);
    this.#running = running;
    const clear = (): void => {
      if (this.#running === running) this.#running = null;
    };
    running.then(clear, clear);
    return running;
  }

  async #runAll(cals: CalendarConfig[], concurrency: number): Promise<SyncReport> {
    const limit = Math.max(1, Math.floor(concurrency));
    const results = new Array<CalendarSyncResult>(cals.length);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < cals.length) {
        const index = next;
        next += 1;
        const cal = cals[index]!;
        try {
          results[index] = await this.syncCalendar(cal);
        } catch (error) {
          results[index] = {
            calendarId: cal.id,
            changed: false,
            info: null,
            errors: [syncErrorOf(cal.id, error)],
            conflicts: [],
          };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, cals.length) }, worker));
    const allErrors = results.flatMap((result) => result.errors);
    const offline = allErrors.length > 0 && allErrors.every((error) => error.kind === 'network');
    return { results, offline };
  }
}
