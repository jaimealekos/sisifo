// Convierte las acciones del usuario en cambios inmediatos de la caché local más
// operaciones en la outbox, y permite deshacerlas.

import {
  IcsError,
  applyDelete,
  applyEdit,
  applyMove,
  createIcs,
  draftFor,
  splitCalendar,
  uidOf,
} from './ical/index.ts';
import { t } from './i18n/index.ts';
import type { CalendarConfig, EditMode, EventDraft, OccurrenceRef, StoredResource, UndoInfo } from './model.ts';
import { newResourceHref } from './providers.ts';
import type { CacheStore, Outbox, OutboxOp } from './store/index.ts';

export interface EditingDeps {
  cache: CacheStore;
  outbox: Outbox;
  calendar(id: string): CalendarConfig; // lanza si no existe
  now(): number;
  newId(): string;
  displayTz(): string;
}

export class EditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EditError';
  }
}

/** Opciones de importación: omitir UIDs concretos y/o los que ya están en el calendario. */
export interface ImportIcsOptions {
  skipUids?: readonly string[];
  skipExisting?: boolean;
}

const MAX_UNDO = 20;

interface UndoSnapshot {
  calendarId: string;
  href: string;
  res: StoredResource | null;
}

interface UndoEntry {
  label: string;
  before: UndoSnapshot[];
}

interface CacheBackup {
  calendarId: string;
  href: string;
  res: StoredResource | null;
}

/** Devuelve la caché al estado previo a los cambios de una acción que no llegó a encolarse. */
async function restoreCache(cache: CacheStore, backups: CacheBackup[]): Promise<void> {
  for (let index = backups.length - 1; index >= 0; index -= 1) {
    const backup = backups[index]!;
    if (backup.res === null) await cache.removeResource(backup.calendarId, backup.href);
    else await cache.putResource(backup.calendarId, backup.res);
  }
}

function putOperation(
  deps: EditingDeps,
  calendarId: string,
  href: string,
  ics: string,
  baseEtag: string | null,
  title: string,
  force = false,
): OutboxOp {
  return {
    id: deps.newId(),
    kind: 'put',
    calendarId,
    href,
    ics,
    baseEtag,
    title,
    createdAt: deps.now(),
    attempts: 0,
    lastError: null,
    force,
  };
}

function deleteOperation(
  deps: EditingDeps,
  calendarId: string,
  href: string,
  baseEtag: string | null,
  title: string,
  force = false,
): OutboxOp {
  return {
    id: deps.newId(),
    kind: 'delete',
    calendarId,
    href,
    baseEtag,
    title,
    createdAt: deps.now(),
    attempts: 0,
    lastError: null,
    force,
  };
}

export class Editor {
  readonly #deps: EditingDeps;
  #undo: UndoEntry[] = [];

  constructor(deps: EditingDeps) {
    this.#deps = deps;
  }

  async create(draft: EventDraft): Promise<UndoInfo> {
    const cal = this.#deps.calendar(draft.calendarId);
    this.#assertWritable(cal);
    const uid = this.#deps.newId();
    const href = newResourceHref(cal, `${uid}@memento`);
    const ics = createIcs(draft, uid, this.#deps.now());
    await this.#transactionally(async (backups) => {
      await this.#cachePut(backups, cal.id, { href, etag: '', ics });
      await this.#deps.outbox.enqueue(putOperation(this.#deps, cal.id, href, ics, null, draft.title));
    });
    this.#pushUndo(t('Evento creado'), [{ calendarId: cal.id, href, res: null }]);
    return this.#info(t('Evento creado'));
  }

  async update(ref: OccurrenceRef, draft: EventDraft, mode: EditMode): Promise<UndoInfo> {
    const source = this.#deps.calendar(ref.calendarId);
    this.#assertWritable(source);
    const res = this.#requireResource(ref);
    const changeCalendar = draft.calendarId !== ref.calendarId;
    if (changeCalendar && mode !== 'all' && ref.recurrenceId !== null) {
      throw new EditError(t('Solo se puede cambiar de calendario la serie entera; elige «Todos».'));
    }
    let result: ReturnType<typeof applyEdit>;
    try {
      result = applyEdit(res.ics, ref.recurrenceId, draft, mode, this.#deps.now(), () => this.#deps.newId());
    } catch (error) {
      throw this.#asEditError(error);
    }

    if (changeCalendar) {
      const dest = this.#deps.calendar(draft.calendarId);
      this.#assertWritable(dest);
      const before = await this.#relocate(source, dest, res, result.ics, uidOf(res.ics));
      this.#pushUndo(t('Evento cambiado de calendario'), before);
      return this.#info(t('Evento cambiado de calendario'));
    }

    const before = await this.#commitSameCalendar(source, res, result.ics, result.newSeries, draft.title);
    this.#pushUndo(t('Evento modificado'), before);
    return this.#info(t('Evento modificado'));
  }

  async move(ref: OccurrenceRef, start: number, end: number, mode: EditMode): Promise<UndoInfo> {
    const cal = this.#deps.calendar(ref.calendarId);
    this.#assertWritable(cal);
    const res = this.#requireResource(ref);
    let result: ReturnType<typeof applyMove>;
    try {
      result = applyMove(res.ics, ref.recurrenceId, start, end, mode, this.#deps.now(), () => this.#deps.newId(), this.#deps.displayTz());
    } catch (error) {
      throw this.#asEditError(error);
    }
    const before = await this.#commitSameCalendar(cal, res, result.ics, result.newSeries, this.#titleOf(cal, res, ref.recurrenceId));
    this.#pushUndo(t('Evento movido'), before);
    return this.#info(t('Evento movido'));
  }

  async remove(ref: OccurrenceRef, mode: EditMode): Promise<UndoInfo> {
    const cal = this.#deps.calendar(ref.calendarId);
    this.#assertWritable(cal);
    const res = this.#requireResource(ref);
    let next: string | null;
    try {
      next = applyDelete(res.ics, ref.recurrenceId, mode, this.#deps.now(), this.#deps.displayTz());
    } catch (error) {
      throw this.#asEditError(error);
    }
    const title = this.#titleOf(cal, res, ref.recurrenceId);
    await this.#transactionally(async (backups) => {
      if (next === null) {
        await this.#cacheRemove(backups, cal.id, res.href);
        await this.#deps.outbox.enqueue(deleteOperation(this.#deps, cal.id, res.href, res.etag, title));
      } else {
        await this.#cachePut(backups, cal.id, { href: res.href, etag: res.etag, ics: next });
        await this.#deps.outbox.enqueue(putOperation(this.#deps, cal.id, res.href, next, res.etag, title));
      }
    });
    this.#pushUndo(t('Evento borrado'), [{ calendarId: cal.id, href: res.href, res }]);
    return this.#info(t('Evento borrado'));
  }

  async moveToCalendar(ref: OccurrenceRef, calendarId: string): Promise<UndoInfo> {
    const source = this.#deps.calendar(ref.calendarId);
    this.#assertWritable(source);
    const res = this.#requireResource(ref);
    if (calendarId === ref.calendarId) return this.#info(t('Evento cambiado de calendario'));
    const dest = this.#deps.calendar(calendarId);
    this.#assertWritable(dest);
    let before: UndoSnapshot[];
    try {
      before = await this.#relocate(source, dest, res, res.ics, uidOf(res.ics));
    } catch (error) {
      throw this.#asEditError(error);
    }
    this.#pushUndo(t('Evento cambiado de calendario'), before);
    return this.#info(t('Evento cambiado de calendario'));
  }

  async importIcs(calendarId: string, ics: string, options: ImportIcsOptions = {}): Promise<number> {
    const cal = this.#deps.calendar(calendarId);
    this.#assertWritable(cal);
    let parts: Array<{ uid: string; ics: string }>;
    try {
      parts = splitCalendar(ics);
    } catch (error) {
      throw this.#asEditError(error);
    }
    const skip = new Set(options.skipUids ?? []);
    const existingByUid = this.#resourcesByUid(cal.id);
    const resources: StoredResource[] = [];
    const operations: OutboxOp[] = [];
    for (const part of parts) {
      if (skip.has(part.uid)) continue;
      const existing = existingByUid.get(part.uid);
      if (existing !== undefined && options.skipExisting === true) continue;
      const href = existing?.href ?? newResourceHref(cal, part.uid);
      const baseEtag = existing?.etag ?? null;
      const title = this.#titleOf(cal, { href, etag: '', ics: part.ics });
      resources.push({ href, etag: existing?.etag ?? '', ics: part.ics });
      operations.push(putOperation(this.#deps, cal.id, href, part.ics, baseEtag, title));
    }
    if (resources.length === 0) return 0;
    // Un solo lote: entra el fichero entero o no entra nada, y se escribe una vez.
    await this.#transactionally(async (backups) => {
      const before = this.#deps.cache.get(cal.id).resources;
      for (const { href } of resources) backups.push({ calendarId: cal.id, href, res: before[href] ?? null });
      await this.#deps.cache.putResources(cal.id, resources);
      await this.#deps.outbox.enqueueAll(operations);
    });
    return resources.length;
  }

  async reapply(calendarId: string, href: string, localIcs: string | null): Promise<void> {
    const cal = this.#deps.calendar(calendarId);
    this.#assertWritable(cal);
    const current = this.#deps.cache.get(calendarId).resources[href];
    const baseEtag = current?.etag ?? null;
    await this.#transactionally(async (backups) => {
      if (localIcs === null) {
        await this.#cacheRemove(backups, calendarId, href);
        await this.#deps.outbox.enqueue(deleteOperation(this.#deps, calendarId, href, baseEtag, this.#titleOf(cal, current), true));
      } else {
        await this.#cachePut(backups, calendarId, { href, etag: current?.etag ?? '', ics: localIcs });
        await this.#deps.outbox.enqueue(
          putOperation(this.#deps, calendarId, href, localIcs, baseEtag, this.#titleOf(cal, { href, etag: '', ics: localIcs }), true),
        );
      }
    });
  }

  async undo(): Promise<UndoInfo | null> {
    const entry = this.#undo.at(-1);
    if (entry === undefined) return null;
    for (const snapshot of entry.before) {
      const cal = this.#deps.calendar(snapshot.calendarId);
      const current = this.#deps.cache.get(snapshot.calendarId).resources[snapshot.href];
      if (snapshot.res === null) {
        if (current === undefined) continue;
        await this.#deps.cache.removeResource(snapshot.calendarId, snapshot.href);
        await this.#deps.outbox.enqueue(
          deleteOperation(this.#deps, snapshot.calendarId, snapshot.href, current.etag, this.#titleOf(cal, current)),
        );
      } else {
        const restored: StoredResource = { ...snapshot.res, etag: current?.etag ?? snapshot.res.etag };
        await this.#deps.cache.putResource(snapshot.calendarId, restored);
        await this.#deps.outbox.enqueue(
          putOperation(this.#deps, snapshot.calendarId, snapshot.href, restored.ics, restored.etag, this.#titleOf(cal, restored)),
        );
      }
    }
    this.#undo.pop();
    return { label: t('Cambio deshecho'), canUndo: this.#undo.length > 0 };
  }

  /** Escribe el resultado de una edición en el mismo calendario. */
  async #commitSameCalendar(
    cal: CalendarConfig,
    original: StoredResource,
    ics: string,
    newSeries: { uid: string; ics: string } | null,
    title: string,
  ): Promise<UndoSnapshot[]> {
    const before: UndoSnapshot[] = [{ calendarId: cal.id, href: original.href, res: original }];
    await this.#transactionally(async (backups) => {
      await this.#cachePut(backups, cal.id, { href: original.href, etag: original.etag, ics });
      await this.#deps.outbox.enqueue(putOperation(this.#deps, cal.id, original.href, ics, original.etag, title));
      if (newSeries !== null) {
        const href = newResourceHref(cal, newSeries.uid);
        await this.#cachePut(backups, cal.id, { href, etag: '', ics: newSeries.ics });
        await this.#deps.outbox.enqueue(putOperation(this.#deps, cal.id, href, newSeries.ics, null, title));
        before.push({ calendarId: cal.id, href, res: null });
      }
    });
    return before;
  }

  /** Aplica cambios de caché y los deshace si cualquiera de los encolados falla. */
  async #transactionally(run: (backups: CacheBackup[]) => Promise<void>): Promise<void> {
    const backups: CacheBackup[] = [];
    try {
      await run(backups);
    } catch (error) {
      await restoreCache(this.#deps.cache, backups);
      throw error;
    }
  }

  async #cachePut(backups: CacheBackup[], calendarId: string, res: StoredResource): Promise<void> {
    backups.push({ calendarId, href: res.href, res: this.#deps.cache.get(calendarId).resources[res.href] ?? null });
    await this.#deps.cache.putResource(calendarId, res);
  }

  async #cacheRemove(backups: CacheBackup[], calendarId: string, href: string): Promise<void> {
    backups.push({ calendarId, href, res: this.#deps.cache.get(calendarId).resources[href] ?? null });
    await this.#deps.cache.removeResource(calendarId, href);
  }

  /** Mueve el recurso (con su texto) al calendario destino y lo borra del origen. */
  async #relocate(
    source: CalendarConfig,
    dest: CalendarConfig,
    res: StoredResource,
    ics: string,
    uid: string,
  ): Promise<UndoSnapshot[]> {
    const existing = this.#findByUid(dest.id, uid);
    const href = existing?.href ?? newResourceHref(dest, uid);
    const before: UndoSnapshot[] = [{ calendarId: source.id, href: res.href, res }];
    await this.#transactionally(async (backups) => {
      await this.#cachePut(backups, dest.id, { href, etag: existing?.etag ?? '', ics });
      await this.#deps.outbox.enqueue(
        putOperation(this.#deps, dest.id, href, ics, existing?.etag ?? null, this.#titleOf(dest, { href, etag: '', ics })),
      );
      await this.#cacheRemove(backups, source.id, res.href);
      await this.#deps.outbox.enqueue(deleteOperation(this.#deps, source.id, res.href, res.etag, this.#titleOf(source, res)));
      before.push(existing === undefined ? { calendarId: dest.id, href, res: null } : { calendarId: dest.id, href, res: existing });
    });
    return before;
  }

  #findByUid(calendarId: string, uid: string): StoredResource | undefined {
    return this.#resourcesByUid(calendarId).get(uid);
  }

  #resourcesByUid(calendarId: string): Map<string, StoredResource> {
    const byUid = new Map<string, StoredResource>();
    for (const res of Object.values(this.#deps.cache.get(calendarId).resources)) {
      try {
        const uid = uidOf(res.ics);
        if (!byUid.has(uid)) byUid.set(uid, res);
      } catch (error) {
        if (!(error instanceof IcsError)) throw error;
        // Recurso ilegible: no puede identificar ningún UID, se ignora.
      }
    }
    return byUid;
  }

  #requireResource(ref: OccurrenceRef): StoredResource {
    const res = this.#deps.cache.get(ref.calendarId).resources[ref.href];
    if (res === undefined) {
      throw new EditError(t('El evento ya no existe; puede que se haya borrado en otro dispositivo.'));
    }
    return res;
  }

  #assertWritable(cal: CalendarConfig): void {
    if (cal.readOnly || cal.kind === 'ics') {
      throw new EditError(t('«{name}» es de solo lectura.', { name: cal.name }));
    }
  }

  #titleOf(cal: CalendarConfig, res: StoredResource | undefined, recurrenceId: string | null = null): string {
    if (res === undefined) return '';
    return draftFor(cal, res, recurrenceId, this.#deps.displayTz()).title;
  }

  #asEditError(error: unknown): unknown {
    if (error instanceof IcsError) return new EditError(error.message);
    return error;
  }

  #pushUndo(label: string, before: UndoSnapshot[]): void {
    this.#undo.push({ label, before });
    if (this.#undo.length > MAX_UNDO) this.#undo.shift();
  }

  #info(label: string): UndoInfo {
    return { label, canUndo: this.#undo.length > 0 };
  }
}
