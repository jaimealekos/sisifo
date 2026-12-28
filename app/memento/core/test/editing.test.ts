// Pruebas del módulo `editing`: interfaz pública y criterios de aceptación del contrato.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { draftFor, splitCalendar, uidOf } from '../src/ical/index.ts';
import type { CalendarConfig, EventDraft, StoredResource } from '../src/model.ts';
import { CacheStore, Outbox } from '../src/store/index.ts';
import { EditError, Editor, type EditingDeps } from '../src/editing.ts';

const MADRID = 'Europe/Madrid';
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ical');

function calendar(id: string, over: Partial<CalendarConfig> = {}): CalendarConfig {
  return {
    id,
    accountId: 'a1',
    kind: 'caldav',
    url: `https://cal.example/${id}/`,
    name: `Calendario ${id}`,
    color: '#123456',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 0,
    highlighted: false,
    localOverrides: [],
    ...over,
  };
}

function fixture(name: string, etag = 'etag'): StoredResource {
  return {
    href: `https://cal.example/${name}`,
    etag,
    ics: fs.readFileSync(path.join(fixtures, name), 'utf8'),
  };
}

function baseDraft(overrides: Partial<EventDraft> = {}): EventDraft {
  return {
    calendarId: 'c1',
    title: 'Evento',
    allDay: false,
    start: Date.UTC(2026, 9, 12, 7, 0),
    end: Date.UTC(2026, 9, 12, 8, 0),
    timezone: MADRID,
    location: 'Sede',
    description: 'Descripción',
    status: 'confirmed',
    alarms: [],
    recurrence: null,
    ...overrides,
  };
}

interface Harness {
  editor: Editor;
  deps: EditingDeps;
  cache: CacheStore;
  outbox: Outbox;
  calendars: Map<string, CalendarConfig>;
  dir: string;
}

/** Outbox de prueba cuyo encolado siempre falla; el resto de métodos no se usan. */
function failingOutbox(): Outbox {
  return {
    enqueue: async () => {
      throw new Error('outbox caída');
    },
    enqueueAll: async () => {
      throw new Error('outbox caída');
    },
  } as unknown as Outbox;
}

async function harness(outbox?: Outbox): Promise<Harness> {
  const dir = await mkdtemp(path.join(tmpdir(), 'memento-editing-'));
  const cache = await CacheStore.open(path.join(dir, 'cache'));
  const box = outbox ?? await Outbox.open(path.join(dir, 'outbox.json'));
  const calendars = new Map<string, CalendarConfig>([['c1', calendar('c1')], ['c2', calendar('c2')]]);
  let seq = 0;
  const deps: EditingDeps = {
    cache,
    outbox: box,
    calendar: (id) => {
      const cal = calendars.get(id);
      if (cal === undefined) throw new Error(`Calendario ${id} inexistente`);
      return cal;
    },
    now: () => 1000,
    newId: () => `id-${(seq += 1)}`,
    displayTz: () => MADRID,
  };
  return { editor: new Editor(deps), deps, cache, outbox: box, calendars, dir };
}

function onlyResource(cache: CacheStore, calendarId: string): StoredResource {
  const resources = Object.values(cache.get(calendarId).resources);
  assert.equal(resources.length, 1);
  return resources[0]!;
}

const isReadOnly = (error: unknown): boolean =>
  error instanceof EditError && /solo lectura/.test(error.message);

describe('Editor.create', () => {
  it('1. crea el recurso, encola una put con baseEtag null y devuelve UndoInfo', async () => {
    const h = await harness();
    try {
      const info = await h.editor.create(baseDraft());

      assert.deepEqual(info, { label: 'Evento creado', canUndo: true });
      const res = onlyResource(h.cache, 'c1');
      assert.match(res.href, /^https:\/\/cal\.example\/c1\/id-\d+%40memento\.ics$/);
      assert.equal(res.etag, '');
      assert.equal(uidOf(res.ics), 'id-1@memento');

      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'put');
      assert.equal(ops[0]?.baseEtag, null);
      assert.equal(ops[0]?.title, 'Evento');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('2. undo tras create deja la caché y la outbox vacías', async () => {
    const h = await harness();
    try {
      await h.editor.create(baseDraft());
      const info = await h.editor.undo();

      assert.deepEqual(info, { label: 'Cambio deshecho', canUndo: false });
      assert.deepEqual(h.cache.get('c1').resources, {});
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.update', () => {
  it('3. edita con el etag anterior y undo restaura el texto original', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const draft = draftFor(calendar('c1'), original, null, MADRID);
      draft.title = 'Editado';

      await h.editor.update({ calendarId: 'c1', href: original.href, recurrenceId: null }, draft, 'all');

      const put = h.outbox.list('c1').at(-1);
      assert.equal(put?.kind, 'put');
      assert.equal(put?.baseEtag, 'e1');
      assert.notEqual(h.cache.get('c1').resources[original.href]?.ics, original.ics);

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      const after = h.outbox.list('c1').at(-1);
      assert.equal(after?.kind, 'put');
      assert.equal(after?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('5. following recorta el maestro y crea la serie nueva; undo deshace la serie nueva', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);
      const ref = { calendarId: 'c1', href: original.href, recurrenceId: '20251022T140000Z' };
      const draft = draftFor(calendar('c1'), original, ref.recurrenceId, MADRID);
      draft.title = 'Nueva serie';

      await h.editor.update(ref, draft, 'following');

      const puts = h.outbox.list('c1').filter((op) => op.kind === 'put');
      assert.equal(puts.length, 2);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 2);

      await h.editor.undo();

      const resources = h.cache.get('c1').resources;
      assert.deepEqual(Object.keys(resources), [original.href]);
      assert.equal(resources[original.href]?.ics, original.ics);
      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'put');
      assert.equal(ops[0]?.kind === 'put' ? ops[0].ics : null, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('cambia de calendario la serie entera: put en destino y delete en origen; undo revierte', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const draft = draftFor(calendar('c1'), original, null, MADRID);
      draft.calendarId = 'c2';
      draft.title = 'Mudado';

      const info = await h.editor.update({ calendarId: 'c1', href: original.href, recurrenceId: null }, draft, 'all');

      assert.equal(info.label, 'Evento cambiado de calendario');
      assert.deepEqual(h.cache.get('c1').resources, {});
      const moved = onlyResource(h.cache, 'c2');
      assert.equal(uidOf(moved.ics), uidOf(original.ics));
      const ops = h.outbox.list();
      assert.ok(ops.some((op) => op.kind === 'put' && op.calendarId === 'c2'));
      assert.ok(ops.some((op) => op.kind === 'delete' && op.calendarId === 'c1'));

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      assert.deepEqual(h.cache.get('c2').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('rechaza cambiar de calendario una ocurrencia en single o following', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);
      const ref = { calendarId: 'c1', href: original.href, recurrenceId: '20251022T140000Z' };
      const draft = draftFor(calendar('c1'), original, ref.recurrenceId, MADRID);
      draft.calendarId = 'c2';

      for (const mode of ['single', 'following'] as const) {
        await assert.rejects(
          h.editor.update(ref, draft, mode),
          (error: unknown) => error instanceof EditError && /serie entera/.test(error.message),
        );
      }
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      assert.deepEqual(h.cache.get('c2').resources, {});
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.move', () => {
  it('mueve una ocurrencia manteniendo el etag y undo la devuelve al inicio original', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const draft = draftFor(calendar('c1'), original, null, MADRID);

      await h.editor.move({ calendarId: 'c1', href: original.href, recurrenceId: null }, draft.start + 3_600_000, draft.end + 3_600_000, 'all');

      const put = h.outbox.list('c1').at(-1);
      assert.equal(put?.kind, 'put');
      assert.equal(put?.baseEtag, 'e1');

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('mueve una sola ocurrencia de una serie creando su excepción', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);
      const rid = '20251008T140000Z';
      const occurrence = draftFor(calendar('c1'), original, rid, MADRID);

      const info = await h.editor.move(
        { calendarId: 'c1', href: original.href, recurrenceId: rid },
        occurrence.start + 3_600_000,
        occurrence.end + 3_600_000,
        'single',
      );

      assert.equal(info.label, 'Evento movido');
      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'put');
      assert.equal(op?.baseEtag, 'e1');
      assert.match(h.cache.get('c1').resources[original.href]?.ics ?? '', /RECURRENCE-ID/);

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('mueve la serie desde una ocurrencia en following y crea la serie nueva', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);
      const rid = '20251022T140000Z';
      const occurrence = draftFor(calendar('c1'), original, rid, MADRID);

      await h.editor.move(
        { calendarId: 'c1', href: original.href, recurrenceId: rid },
        occurrence.start + 3_600_000,
        occurrence.end + 3_600_000,
        'following',
      );

      assert.equal(h.outbox.list('c1').filter((op) => op.kind === 'put').length, 2);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 2);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.remove', () => {
  it('4a. remove single en una serie encola una put con EXDATE', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);

      const info = await h.editor.remove({ calendarId: 'c1', href: original.href, recurrenceId: '20251008T140000Z' }, 'single');

      assert.equal(info.label, 'Evento borrado');
      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'put');
      assert.match(op?.kind === 'put' ? op.ics : '', /EXDATE/);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('4b. remove all encola un delete y quita el recurso de la caché', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);

      await h.editor.remove({ calendarId: 'c1', href: original.href, recurrenceId: '20251022T140000Z' }, 'all');

      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'delete');
      assert.equal(op?.baseEtag, 'e1');
      assert.deepEqual(h.cache.get('c1').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('undo tras remove restaura el recurso en la caché', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-exceptions.ics', 'e1');
      await h.cache.putResource('c1', original);

      await h.editor.remove({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'all');
      assert.deepEqual(h.cache.get('c1').resources, {});

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.moveToCalendar', () => {
  it('6. put en destino y delete en origen; undo lo revierte', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      const info = await h.editor.moveToCalendar({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'c2');

      assert.equal(info.label, 'Evento cambiado de calendario');
      assert.deepEqual(h.cache.get('c1').resources, {});
      const moved = onlyResource(h.cache, 'c2');
      assert.equal(moved.ics, original.ics);
      assert.equal(uidOf(moved.ics), uidOf(original.ics));
      const op = h.outbox.list().find((candidate) => candidate.calendarId === 'c1');
      assert.equal(op?.kind, 'delete');

      await h.editor.undo();

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      assert.deepEqual(h.cache.get('c2').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('sobrescribe un recurso del destino con el mismo UID', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      const uid = uidOf(original.ics);
      const existing: StoredResource = { href: `https://cal.example/c2/${encodeURIComponent(uid)}.ics`, etag: 'e2', ics: original.ics };
      await h.cache.putResource('c1', original);
      await h.cache.putResource('c2', existing);

      await h.editor.moveToCalendar({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'c2');

      const resources = h.cache.get('c2').resources;
      assert.deepEqual(Object.keys(resources), [existing.href]);
      assert.equal(resources[existing.href]?.etag, 'e2');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('al mismo calendario no hace nada ni apila deshacer; valida que exista', async () => {
    const h = await harness();
    try {
      const created = await h.editor.create(baseDraft());
      const href = onlyResource(h.cache, 'c1').href;

      const info = await h.editor.moveToCalendar({ calendarId: 'c1', href, recurrenceId: null }, 'c1');
      assert.equal(info.canUndo, true);
      assert.equal(created.canUndo, true);

      const undone = await h.editor.undo();
      assert.deepEqual(undone, { label: 'Cambio deshecho', canUndo: false });
      assert.deepEqual(h.cache.get('c1').resources, {});

      await assert.rejects(
        h.editor.moveToCalendar({ calendarId: 'c1', href: 'https://cal.example/c1/ausente.ics', recurrenceId: null }, 'c1'),
        (error: unknown) => error instanceof EditError && /ya no existe/.test(error.message),
      );
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('undo tras moveToCalendar restaura el recurso sobrescrito del destino', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      const uid = uidOf(original.ics);
      const existingIcs = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        'DTSTAMP:20260101T000000Z',
        'DTSTART:20261014T073000Z',
        'DTEND:20261014T081500Z',
        'SUMMARY:Otro evento',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n';
      const existing: StoredResource = { href: 'https://cal.example/c2/otro.ics', etag: 'e2', ics: existingIcs };
      await h.cache.putResource('c1', original);
      await h.cache.putResource('c2', existing);

      await h.editor.moveToCalendar({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'c2');
      assert.equal(h.cache.get('c2').resources[existing.href]?.ics, original.ics);

      await h.editor.undo();

      assert.equal(h.cache.get('c2').resources[existing.href]?.ics, existingIcs);
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

});

describe('Editor.importIcs', () => {
  it('8. importa un recurso por UID y devuelve el número', async () => {
    const h = await harness();
    try {
      const count = await h.editor.importIcs('c1', fixture('multi.ics').ics);

      assert.equal(count, 3);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 3);
      const puts = h.outbox.list('c1');
      assert.equal(puts.length, 3);
      assert.ok(puts.every((op) => op.kind === 'put'));
      assert.ok(puts.every((op) => op.baseEtag === null));
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('sobrescribe el recurso existente con el mismo UID', async () => {
    const h = await harness();
    try {
      const part = splitCalendar(fixture('multi.ics').ics).find((candidate) => candidate.uid === 'multi-a@memento')!;
      const existing: StoredResource = { href: 'https://cal.example/c1/existente.ics', etag: 'e9', ics: part.ics };
      await h.cache.putResource('c1', existing);

      const count = await h.editor.importIcs('c1', fixture('multi.ics').ics);

      assert.equal(count, 3);
      assert.equal(h.cache.get('c1').resources[existing.href]?.etag, 'e9');
      const op = h.outbox.list('c1').find((candidate) => candidate.href === existing.href);
      assert.equal(op?.kind, 'put');
      assert.equal(op?.baseEtag, 'e9');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('agrupa en un recurso los VEVENT con el mismo UID', async () => {
    const h = await harness();
    try {
      const count = await h.editor.importIcs('c1', fixture('multi.ics').ics);

      assert.equal(count, 3); // multi.ics tiene 4 VEVENT pero multi-b aparece dos veces
      const resource = Object.values(h.cache.get('c1').resources).find((res) => /multi-b@memento/.test(res.ics));
      assert.ok(resource);
      assert.match(resource.ics, /Serie B/);
      assert.match(resource.ics, /Excepción B/);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('conserva los VTIMEZONE que usa cada recurso', async () => {
    const h = await harness();
    try {
      await h.editor.importIcs('c1', fixture('multi.ics').ics);

      const resource = Object.values(h.cache.get('c1').resources).find((res) => /multi-a@memento/.test(res.ics))!;
      assert.match(resource.ics, /BEGIN:VTIMEZONE/);
      assert.match(resource.ics, /TZID:Europe\/Madrid/);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('los eventos sin UID entran todos, y repetir la importación no los duplica', async () => {
    const h = await harness();
    try {
      const event = (title: string) => `BEGIN:VEVENT\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20260110T100000Z\r\nDTEND:20260110T110000Z\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;
      const file = (stamp: string) => `\uFEFFBEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//x//ES\r\n${event('Uno')}${event('Dos')}END:VCALENDAR\r\n`.replaceAll('20260101', stamp);

      assert.equal(await h.editor.importIcs('c1', file('20260101')), 2);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 2);
      assert.equal(await h.editor.importIcs('c1', file('20260202'), { skipExisting: true }), 0);
      assert.ok(Object.values(h.cache.get('c1').resources).every((res) => /UID:sin-uid-/.test(res.ics)));
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('un fichero con muchos eventos se escribe de una vez', async (t) => {
    const h = await harness();
    try {
      const events = Array.from({ length: 1000 }, (_, i) =>
        `BEGIN:VEVENT\r\nUID:lote-${i}\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20260110T100000Z\r\nDTEND:20260110T110000Z\r\nSUMMARY:E${i}\r\nEND:VEVENT\r\n`).join('');
      const puts = t.mock.method(h.cache, 'putResources');
      const queued = t.mock.method(h.outbox, 'enqueueAll');
      const count = await h.editor.importIcs('c1', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//x//ES\r\n${events}END:VCALENDAR\r\n`);
      assert.equal(count, 1000);
      assert.equal(puts.mock.callCount(), 1);
      assert.equal(queued.mock.callCount(), 1);
      assert.equal(h.outbox.size(), 1000);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('omite UIDs indicados y los que ya existen si se pide', async () => {
    const h = await harness();
    try {
      const part = splitCalendar(fixture('multi.ics').ics).find((candidate) => candidate.uid === 'multi-a@memento')!;
      const existing: StoredResource = { href: 'https://cal.example/c1/existente.ics', etag: 'e9', ics: part.ics };
      await h.cache.putResource('c1', existing);

      const count = await h.editor.importIcs('c1', fixture('multi.ics').ics, {
        skipUids: ['multi-c@memento'],
        skipExisting: true,
      });

      assert.equal(count, 1);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 2);
      assert.equal(h.outbox.list('c1').some((op) => op.href === existing.href), false);
      assert.equal(Object.values(h.cache.get('c1').resources).some((res) => /multi-c@memento/.test(res.ics)), false);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.reapply', () => {
  it('10. encola una put con force', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      await h.editor.reapply('c1', original.href, original.ics);

      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'put');
      assert.equal(op?.force, true);
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('con localIcs null borra el recurso y encola un delete con force', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      await h.editor.reapply('c1', original.href, null);

      assert.deepEqual(h.cache.get('c1').resources, {});
      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'delete');
      assert.equal(op?.force, true);
      assert.equal(op?.baseEtag, 'e1');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor.undo', () => {
  it('9. con 21 acciones solo se pueden deshacer 20', async () => {
    const h = await harness();
    try {
      for (let index = 0; index < 21; index += 1) {
        await h.editor.create(baseDraft({ title: `Evento ${index}` }));
      }

      let undone = 0;
      while ((await h.editor.undo()) !== null) undone += 1;

      assert.equal(undone, 20);
      assert.equal(Object.keys(h.cache.get('c1').resources).length, 1);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('sin entradas devuelve null', async () => {
    const h = await harness();
    try {
      assert.equal(await h.editor.undo(), null);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('conserva el etag actual del servidor y lo usa como base del put', async () => {
    const h = await harness();
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const draft = draftFor(calendar('c1'), original, null, MADRID);
      draft.title = 'Editado';
      await h.editor.update({ calendarId: 'c1', href: original.href, recurrenceId: null }, draft, 'all');

      const edited = h.cache.get('c1').resources[original.href]!;
      await h.cache.putResource('c1', { ...edited, etag: 'server-2' }); // el servidor publicó una versión nueva

      await h.editor.undo();

      const restored = h.cache.get('c1').resources[original.href]!;
      assert.equal(restored.ics, original.ics);
      assert.equal(restored.etag, 'server-2');
      const op = h.outbox.list('c1').at(-1);
      assert.equal(op?.kind, 'put');
      assert.equal(op?.kind === 'put' ? op.ics : null, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('errores', () => {
  it('7. editar un calendario de solo lectura lanza EditError sin tocar caché ni outbox', async () => {
    const h = await harness();
    try {
      h.calendars.set('ro', calendar('ro', { readOnly: true }));
      const info = await h.editor.create(baseDraft({ calendarId: 'ro' })).catch((error: unknown) => error);

      assert.ok(info instanceof EditError);
      assert.match(info.message, /«Calendario ro» es de solo lectura\./);
      assert.deepEqual(h.cache.get('ro').resources, {});
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('rechaza editar una suscripción ics como origen', async () => {
    const h = await harness();
    try {
      h.calendars.set('ics', calendar('ics', { kind: 'ics', readOnly: true }));
      await assert.rejects(h.editor.create(baseDraft({ calendarId: 'ics' })), isReadOnly);
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('lanza EditError si el recurso ya no está en la caché', async () => {
    const h = await harness();
    try {
      await assert.rejects(
        h.editor.remove({ calendarId: 'c1', href: 'https://cal.example/c1/ausente.ics', recurrenceId: null }, 'all'),
        (error: unknown) => error instanceof EditError && /ya no existe/.test(error.message),
      );
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('reenvía los IcsError como EditError con su mensaje', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'https://cal.example/c1/bad.ics', etag: 'e1', ics: 'esto no es un calendario' });
      const draft = baseDraft();
      await assert.rejects(
        h.editor.update({ calendarId: 'c1', href: 'https://cal.example/c1/bad.ics', recurrenceId: null }, draft, 'all'),
        (error: unknown) => error instanceof EditError && error.message.length > 0,
      );
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('rechaza update, move, remove y reapply con origen de solo lectura', async () => {
    const h = await harness();
    try {
      h.calendars.set('ro', calendar('ro', { readOnly: true }));
      const ref = { calendarId: 'ro', href: 'https://cal.example/ro/x.ics', recurrenceId: null };

      await assert.rejects(h.editor.update(ref, baseDraft({ calendarId: 'ro' }), 'all'), isReadOnly);
      await assert.rejects(h.editor.move(ref, 0, 1, 'single'), isReadOnly);
      await assert.rejects(h.editor.remove(ref, 'all'), isReadOnly);
      await assert.rejects(h.editor.reapply('ro', ref.href, 'BEGIN:VCALENDAR'), isReadOnly);
      await assert.rejects(h.editor.importIcs('ro', fixture('multi.ics').ics), isReadOnly);

      assert.deepEqual(h.cache.get('ro').resources, {});
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('rechaza usar un calendario de solo lectura como destino', async () => {
    const h = await harness();
    try {
      h.calendars.set('ro', calendar('ro', { readOnly: true }));
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const ref = { calendarId: 'c1', href: original.href, recurrenceId: null };
      const draft = draftFor(calendar('c1'), original, null, MADRID);
      draft.calendarId = 'ro';

      await assert.rejects(h.editor.moveToCalendar(ref, 'ro'), isReadOnly);
      await assert.rejects(h.editor.update(ref, draft, 'all'), isReadOnly);

      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      assert.deepEqual(h.cache.get('ro').resources, {});
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('Editor con outbox que falla', () => {
  it('create restaura la caché', async () => {
    const h = await harness(failingOutbox());
    try {
      await assert.rejects(h.editor.create(baseDraft()), /outbox caída/);
      assert.deepEqual(h.cache.get('c1').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('update restaura el recurso previo', async () => {
    const h = await harness(failingOutbox());
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);
      const draft = draftFor(calendar('c1'), original, null, MADRID);
      draft.title = 'Editado';

      await assert.rejects(
        h.editor.update({ calendarId: 'c1', href: original.href, recurrenceId: null }, draft, 'all'),
        /outbox caída/,
      );
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('remove restaura el recurso previo', async () => {
    const h = await harness(failingOutbox());
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      await assert.rejects(h.editor.remove({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'all'), /outbox caída/);
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('moveToCalendar restaura origen y destino', async () => {
    const h = await harness(failingOutbox());
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      await assert.rejects(
        h.editor.moveToCalendar({ calendarId: 'c1', href: original.href, recurrenceId: null }, 'c2'),
        /outbox caída/,
      );
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
      assert.deepEqual(h.cache.get('c2').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('importIcs restaura el recurso del UID que falla', async () => {
    const h = await harness(failingOutbox());
    try {
      await assert.rejects(h.editor.importIcs('c1', fixture('multi.ics').ics), /outbox caída/);
      assert.deepEqual(h.cache.get('c1').resources, {});
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('reapply restaura el recurso previo', async () => {
    const h = await harness(failingOutbox());
    try {
      const original = fixture('zoho-single.ics', 'e1');
      await h.cache.putResource('c1', original);

      await assert.rejects(h.editor.reapply('c1', original.href, original.ics), /outbox caída/);
      assert.equal(h.cache.get('c1').resources[original.href]?.ics, original.ics);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});
