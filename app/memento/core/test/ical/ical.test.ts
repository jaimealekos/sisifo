// Pruebas del módulo `ical`: interfaz pública y criterios de aceptación del contrato.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IcsError,
  applyDelete,
  applyEdit,
  applyMove,
  createIcs,
  draftFor,
  expandResource,
  joinCalendar,
  splitCalendar,
  uidOf,
} from '../../src/ical/index.ts';
import * as core from '../../src/index.ts';
import type { CalendarConfig, EventDraft, StoredResource } from '../../src/model.ts';
import { fromDayKey, zonedParts } from '../../src/time.ts';

const MADRID = 'Europe/Madrid';
const AMSTERDAM = 'Europe/Amsterdam';
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'ical');

const cal: CalendarConfig = {
  id: 'cal-1',
  accountId: null,
  kind: 'ics',
  url: 'https://example.test/cal/',
  name: 'Calendario',
  color: '#aabbcc',
  group: 'mine',
  readOnly: false,
  hidden: false,
  order: 0,
  highlighted: false,
  localOverrides: [],
};

function fixture(name: string): StoredResource {
  return { href: `https://example.test/${name}`, etag: 'etag', ics: fs.readFileSync(path.join(fixtures, name), 'utf8') };
}

function inline(href: string, ics: string): StoredResource {
  return { href: `https://example.test/${href}`, etag: 'etag', ics };
}

const DAY_MS = 86_400_000;

function simpleIcs(tzid: string): StoredResource {
  return inline(
    'simple.ics',
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Memento//Test//ES',
      'BEGIN:VEVENT',
      'UID:simple@memento',
      'DTSTAMP:20260101T000000Z',
      `DTSTART;TZID=${tzid}:20261012T090000`,
      `DTEND;TZID=${tzid}:20261012T100000`,
      'SUMMARY:Simple',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n',
  );
}

function baseDraft(overrides: Partial<EventDraft> = {}): EventDraft {
  return {
    calendarId: cal.id,
    title: 'Evento',
    allDay: false,
    start: fromDayKey('2026-10-12', MADRID) + 9 * 3_600_000,
    end: fromDayKey('2026-10-12', MADRID) + 10 * 3_600_000,
    timezone: MADRID,
    location: 'Sede',
    description: 'Descripción',
    status: 'confirmed',
    alarms: [{ minutesBefore: 10 }],
    recurrence: null,
    ...overrides,
  };
}

describe('índice del paquete', () => {
  it('reexporta la interfaz pública de ical', () => {
    assert.equal(typeof core.expandResource, 'function');
    assert.equal(typeof core.applyEdit, 'function');
    assert.equal(typeof core.splitCalendar, 'function');
  });
});

describe('expandResource', () => {
  it('lee un evento simple con TZID y da el mismo instante con otra displayTz', () => {
    const range = { start: Date.UTC(2026, 9, 12), end: Date.UTC(2026, 9, 13) };
    const madrid = expandResource(cal, simpleIcs(MADRID), range, MADRID);
    const amsterdam = expandResource(cal, simpleIcs(AMSTERDAM), range, 'America/New_York');
    assert.equal(madrid.length, 1);
    assert.equal(amsterdam.length, 1);
    assert.equal(madrid[0]?.start, Date.UTC(2026, 9, 12, 7, 0));
    assert.equal(madrid[0]?.end, Date.UTC(2026, 9, 12, 8, 0));
    assert.equal(madrid[0]?.timezone, MADRID);
    assert.equal(amsterdam[0]?.start, Date.UTC(2026, 9, 12, 7, 0));
    assert.equal(amsterdam[0]?.timezone, AMSTERDAM);
    assert.equal(madrid[0]?.key, `cal-1|https://example.test/simple.ics|`);
  });

  it('expande la serie quincenal manteniendo las 09:00 locales antes y después del cambio de hora', () => {
    const range = { start: fromDayKey('2026-10-01', MADRID), end: fromDayKey('2026-11-01', MADRID) };
    const occurrences = expandResource(cal, fixture('weekly.ics'), range, MADRID);
    assert.deepEqual(occurrences.map((o) => o.recurrenceId), ['20261014T070000Z', '20261028T080000Z']);
    for (const occurrence of occurrences) {
      assert.equal(zonedParts(occurrence.start, MADRID).hour, 9);
      assert.equal(occurrence.isRecurring, true);
    }
  });

  it('omite las fechas con EXDATE y respeta la excepción movida con su título y recurrenceId originales', () => {
    const november = expandResource(cal, fixture('zoho-exceptions.ics'), {
      start: fromDayKey('2025-10-27', MADRID),
      end: fromDayKey('2025-11-27', MADRID),
    }, MADRID);
    assert.equal(november.length, 0);

    const december = expandResource(cal, fixture('zoho-exceptions.ics'), {
      start: fromDayKey('2025-12-01', MADRID),
      end: fromDayKey('2025-12-05', MADRID),
    }, MADRID);
    assert.equal(december.length, 1);
    assert.equal(december[0]?.recurrenceId, '20251203T150000Z');
    assert.equal(december[0]?.title, 'Reunión movida');
    assert.equal(december[0]?.start, Date.UTC(2025, 11, 3, 14, 0));
  });

  it('excluye un EXDATE en UTC aunque el recurso no traiga VTIMEZONE', () => {
    const noTimezone = inline(
      'no-tz.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:no-tz@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20260107T090000',
        'DTEND;TZID=Europe/Madrid:20260107T100000',
        'RRULE:FREQ=WEEKLY;BYDAY=WE',
        'EXDATE:20260114T080000Z',
        'SUMMARY:Serie sin VTIMEZONE',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const excluded = expandResource(cal, noTimezone, {
      start: fromDayKey('2026-01-12', MADRID),
      end: fromDayKey('2026-01-15', MADRID),
    }, MADRID);
    assert.equal(excluded.length, 0);

    const nextWeek = expandResource(cal, noTimezone, {
      start: fromDayKey('2026-01-19', MADRID),
      end: fromDayKey('2026-01-23', MADRID),
    }, MADRID);
    assert.deepEqual(nextWeek.map((o) => o.recurrenceId), ['20260121T080000Z']);
  });

  it('incluye una excepción movida al rango aunque su RECURRENCE-ID quede fuera', () => {
    const moved = inline(
      'moved-in.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:moved-in@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20260107T090000',
        'DTEND;TZID=Europe/Madrid:20260107T100000',
        'RRULE:FREQ=WEEKLY;BYDAY=WE',
        'SUMMARY:Serie',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:moved-in@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20260115T110000',
        'DTEND;TZID=Europe/Madrid:20260115T120000',
        'RECURRENCE-ID:20260610T070000Z',
        'SUMMARY:Movida',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const occurrences = expandResource(cal, moved, {
      start: fromDayKey('2026-01-15', MADRID),
      end: fromDayKey('2026-01-16', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.recurrenceId, '20260610T070000Z');
    assert.equal(occurrences[0]?.title, 'Movida');
    assert.equal(occurrences[0]?.start, Date.UTC(2026, 0, 15, 10, 0));
  });

  it('admite una excepción de día entero dentro de una serie con hora', () => {
    const day = expandResource(cal, fixture('zoho-exceptions.ics'), {
      start: fromDayKey('2026-10-07', MADRID),
      end: fromDayKey('2026-10-08', MADRID),
    }, MADRID);
    assert.equal(day.length, 1);
    assert.equal(day[0]?.allDay, true);
    assert.equal(day[0]?.recurrenceId, '20261007T140000Z');
    assert.equal(day[0]?.title, 'Excepción de día entero');
    assert.equal(day[0]?.start, fromDayKey('2026-10-07', MADRID));
    assert.equal(day[0]?.end, fromDayKey('2026-10-08', MADRID));
  });

  it('expande un evento de día entero de 3 días en un rango que solo cubre el 12', () => {
    const occurrences = expandResource(cal, fixture('zoho-allday.ics'), {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.allDay, true);
    assert.equal(occurrences[0]?.end - (occurrences[0]?.start ?? 0), 3 * DAY_MS);
  });

  it('expande una serie diaria infinita en un año y termina rápido', () => {
    const range = { start: fromDayKey('2026-01-01', MADRID), end: fromDayKey('2027-01-01', MADRID) };
    // Calentamiento de la librería para medir solo la expansión.
    expandResource(cal, fixture('daily.ics'), range, MADRID);
    const started = Date.now();
    const occurrences = expandResource(cal, fixture('daily.ics'), range, MADRID);
    const elapsed = Date.now() - started;
    assert.equal(occurrences.length, 365);
    assert.ok(elapsed < 200, `la expansión tardó ${elapsed} ms`);
  });

  it('no agota el límite de iteraciones con series que empiezan años antes del rango', () => {
    const ancient = inline(
      'ancient.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:ancient@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20100101T090000',
        'DTEND;TZID=Europe/Madrid:20100101T093000',
        'RRULE:FREQ=DAILY',
        'SUMMARY:Antigua',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const occurrences = expandResource(cal, ancient, {
      start: fromDayKey('2026-01-01', MADRID),
      end: fromDayKey('2027-01-01', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 365);
  });

  it('trunca el salto de ocurrencias anteriores al rango y avisa una vez', () => {
    const secondly = inline(
      'secondly.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:secondly@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20100101T090000',
        'DTEND;TZID=Europe/Madrid:20100101T090100',
        'RRULE:FREQ=SECONDLY',
        'SUMMARY:Cada segundo',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message?: unknown) => {
      warnings.push(String(message));
    };
    try {
      const started = Date.now();
      const occurrences = expandResource(cal, secondly, {
        start: fromDayKey('2026-01-01', MADRID),
        end: fromDayKey('2026-01-02', MADRID),
      }, MADRID);
      const elapsed = Date.now() - started;
      assert.deepEqual(occurrences, []);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0] ?? '', /truncó/);
      assert.ok(elapsed < 1000, `el salto tardó ${elapsed} ms`);
    } finally {
      console.warn = originalWarn;
    }
  });

  it('extrae alarmas relativas al inicio e ignora las absolutas', () => {
    const single = expandResource(cal, fixture('zoho-single.ics'), {
      start: fromDayKey('2026-10-14', MADRID),
      end: fromDayKey('2026-10-15', MADRID),
    }, MADRID);
    assert.deepEqual(single[0]?.alarms, [{ minutesBefore: 15 }]);

    const allday = expandResource(cal, fixture('zoho-allday.ics'), {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.deepEqual(allday[0]?.alarms, [{ minutesBefore: 1440 }]);
  });

  it('incluye una serie nocturna que empieza antes del rango pero lo solapa', () => {
    const nightly = inline(
      'nightly.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:nightly@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20261011T220000',
        'DTEND;TZID=Europe/Madrid:20261012T020000',
        'RRULE:FREQ=DAILY',
        'SUMMARY:Nocturna',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const occurrences = expandResource(cal, nightly, {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-12', MADRID) + 12 * 3_600_000,
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.start, Date.UTC(2026, 9, 11, 20, 0));
    assert.equal(occurrences[0]?.end, Date.UTC(2026, 9, 12, 0, 0));
  });

  it('incluye un evento de día entero semanal que cubre el lunes desde el sábado', () => {
    const weekend = inline(
      'weekend.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:weekend@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;VALUE=DATE:20261010',
        'DTEND;VALUE=DATE:20261013',
        'RRULE:FREQ=WEEKLY;BYDAY=SA',
        'SUMMARY:Fin de semana largo',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const occurrences = expandResource(cal, weekend, {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.allDay, true);
    assert.equal(occurrences[0]?.start, fromDayKey('2026-10-10', MADRID));
    assert.equal(occurrences[0]?.end, fromDayKey('2026-10-13', MADRID));
  });

  it('corta la expansión a 5000 iteraciones dentro del rango', () => {
    const perMinute = inline(
      'per-minute.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:per-minute@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART;TZID=Europe/Madrid:20261012T090000',
        'DTEND;TZID=Europe/Madrid:20261012T090100',
        'RRULE:FREQ=MINUTELY',
        'SUMMARY:Por minuto',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const start = fromDayKey('2026-10-12', MADRID) + 9 * 3_600_000;
    const occurrences = expandResource(cal, perMinute, {
      start,
      end: start + 5001 * 60_000,
    }, MADRID);
    assert.equal(occurrences.length, 5000);
  });
});

describe('createIcs', () => {
  it('produce un texto que se vuelve a leer con los mismos campos e incluye el VTIMEZONE', () => {
    const draft = baseDraft();
    const text = createIcs(draft, 'nuevo', Date.UTC(2026, 9, 9, 12));
    assert.match(text, /BEGIN:VTIMEZONE/);
    assert.match(text, /TZID:Europe\/Madrid/);
    assert.match(text, /RRULE:FREQ=YEARLY/);
    assert.equal(uidOf(text), 'nuevo@memento');

    const occurrences = expandResource(cal, inline('nuevo.ics', text), {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.title, draft.title);
    assert.equal(occurrences[0]?.location, draft.location);
    assert.equal(occurrences[0]?.description, draft.description);
    assert.equal(occurrences[0]?.start, draft.start);
    assert.equal(occurrences[0]?.end, draft.end);
    assert.equal(occurrences[0]?.timezone, MADRID);
    assert.deepEqual(occurrences[0]?.alarms, draft.alarms);
  });
});

describe('applyEdit y applyDelete', () => {
  it('conserva las propiedades desconocidas del recurso original y sube SEQUENCE', () => {
    const source = fixture('zoho-single.ics');
    const draft = draftFor(cal, source, null, MADRID);
    draft.title = 'Editado';
    const result = applyEdit(source.ics, null, draft, 'all', Date.UTC(2026, 9, 9), () => 'nuevo');
    assert.equal(result.newSeries, null);
    assert.match(result.ics, /ORGANIZER/);
    assert.match(result.ics, /IMPORTANT:0/);
    assert.match(result.ics, /X-WR-CALNAME:Calendario B/);
    assert.match(result.ics, /X-ZOHO-PRUEBA:conservar/);
    assert.match(result.ics, /SEQUENCE:1/);
    assert.match(result.ics, /SUMMARY:Editado/);
  });

  it('mode all desde una ocurrencia no primera conserva el inicio de la serie', () => {
    const source = fixture('zoho-exceptions.ics');
    const draft = draftFor(cal, source, '20251008T140000Z', MADRID);
    draft.start += 3_600_000;
    draft.end += 3_600_000;
    const result = applyEdit(source.ics, '20251008T140000Z', draft, 'all', Date.UTC(2026, 9, 9), () => 'x');
    assert.equal(result.newSeries, null);
    assert.match(result.ics, /DTSTART;TZID=Europe\/Madrid:20250910T170000/);
    const occurrences = expandResource(cal, inline('all-shift.ics', result.ics), {
      start: fromDayKey('2025-09-08', MADRID),
      end: fromDayKey('2025-09-30', MADRID),
    }, MADRID);
    assert.deepEqual(occurrences.map((o) => o.start), [Date.UTC(2025, 8, 10, 15, 0), Date.UTC(2025, 8, 24, 15, 0)]);
  });

  it('edita una sola ocurrencia y no toca las demás', () => {
    const source = fixture('zoho-exceptions.ics');
    const draft = draftFor(cal, source, '20251008T140000Z', MADRID);
    draft.title = 'Cambiada';
    const result = applyEdit(source.ics, '20251008T140000Z', draft, 'single', Date.UTC(2026, 9, 9), () => 'nuevo');
    assert.equal(result.newSeries, null);
    const occurrences = expandResource(cal, inline('single.ics', result.ics), {
      start: fromDayKey('2025-10-01', MADRID),
      end: fromDayKey('2025-10-31', MADRID),
    }, MADRID);
    assert.deepEqual(occurrences.map((o) => [o.recurrenceId, o.title]), [
      ['20251008T140000Z', 'Cambiada'],
      ['20251022T140000Z', 'Reunión quincenal'],
    ]);
  });

  it('borra una sola ocurrencia con EXDATE y desaparece de la expansión', () => {
    const source = fixture('zoho-exceptions.ics');
    const result = applyDelete(source.ics, '20251008T140000Z', 'single', Date.UTC(2026, 9, 9), MADRID);
    assert.ok(result !== null);
    assert.match(result, /EXDATE/);
    const occurrences = expandResource(cal, inline('deleted.ics', result), {
      start: fromDayKey('2025-10-06', MADRID),
      end: fromDayKey('2025-10-10', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 0);
  });

  it('borra solo la primera ocurrencia con mode single sin eliminar la serie', () => {
    const source = fixture('zoho-exceptions.ics');
    const result = applyDelete(source.ics, '20250910T140000Z', 'single', Date.UTC(2026, 9, 9), MADRID);
    assert.ok(result !== null);
    assert.match(result, /EXDATE:20250910T140000Z/);
    const occurrences = expandResource(cal, inline('first-deleted.ics', result), {
      start: fromDayKey('2025-09-08', MADRID),
      end: fromDayKey('2025-09-12', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 0);
  });

  it('borra una ocurrencia de una serie flotante usando displayTz para el recurrenceId', () => {
    const floating = inline(
      'floating.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:floating@memento',
        'DTSTAMP:20260101T000000Z',
        'DTSTART:20261012T090000',
        'DTEND:20261012T100000',
        'RRULE:FREQ=DAILY',
        'SUMMARY:Flotante',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const result = applyDelete(floating.ics, '20261013T070000Z', 'single', Date.UTC(2026, 9, 9), MADRID);
    assert.ok(result !== null);
    assert.match(result, /EXDATE:20261013T070000Z/);

    const deleted = expandResource(cal, inline('floating-deleted.ics', result), {
      start: fromDayKey('2026-10-13', MADRID),
      end: fromDayKey('2026-10-14', MADRID),
    }, MADRID);
    assert.equal(deleted.length, 0);

    const kept = expandResource(cal, inline('floating-deleted.ics', result), {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.start, Date.UTC(2026, 9, 12, 7, 0));
  });

  it('edita la serie a partir de la 4ª ocurrencia sin duplicar ni perder fechas', () => {
    const source = fixture('zoho-exceptions.ics');
    const draft = draftFor(cal, source, '20251022T140000Z', MADRID);
    draft.title = 'Nueva serie';
    const result = applyEdit(source.ics, '20251022T140000Z', draft, 'following', Date.UTC(2026, 9, 9), () => 'serie-2');
    assert.ok(result.newSeries !== null);
    assert.equal(result.newSeries.uid, 'serie-2@memento');
    assert.match(result.ics, /UNTIL=/);

    const range = { start: fromDayKey('2025-09-01', MADRID), end: fromDayKey('2026-01-01', MADRID) };
    const before = expandResource(cal, inline('before.ics', result.ics), range, MADRID).map((o) => o.recurrenceId);
    const after = expandResource(cal, inline('after.ics', result.newSeries.ics), range, MADRID).map((o) => o.recurrenceId);
    const all = [...before, ...after];
    assert.deepEqual(before, ['20250910T140000Z', '20250924T140000Z', '20251008T140000Z']);
    // 2025-11-05 y 2025-11-19 están excluidas por EXDATE también en la serie nueva.
    assert.deepEqual(after, ['20251022T140000Z', '20251203T150000Z', '20251217T150000Z', '20251231T150000Z']);
    assert.equal(new Set(all).size, all.length);
    assert.ok(after.includes('20251203T150000Z'));
  });

  it('following con cambio de hora desplaza RECURRENCE-ID y EXDATE sin duplicar ni dejar huérfanos', () => {
    const source = fixture('zoho-exceptions.ics');
    const draft = draftFor(cal, source, '20251022T140000Z', MADRID);
    draft.start += 3_600_000;
    draft.end += 3_600_000;
    const result = applyEdit(source.ics, '20251022T140000Z', draft, 'following', Date.UTC(2026, 9, 9), () => 'serie-2');
    assert.ok(result.newSeries !== null);
    assert.equal((result.ics.match(/BEGIN:VEVENT/g) ?? []).length, 1);
    assert.equal((result.newSeries.ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);

    const range = { start: fromDayKey('2025-09-01', MADRID), end: fromDayKey('2026-01-01', MADRID) };
    const before = expandResource(cal, inline('shift-before.ics', result.ics), range, MADRID).map((o) => o.recurrenceId);
    const after = expandResource(cal, inline('shift-after.ics', result.newSeries.ics), range, MADRID).map((o) => o.recurrenceId);
    const all = [...before, ...after];
    assert.deepEqual(after, ['20251022T150000Z', '20251203T160000Z', '20251217T160000Z', '20251231T160000Z']);
    assert.ok(!after.includes('20251105T160000Z') && !after.includes('20251119T160000Z'));
    assert.equal(new Set(all).size, all.length);
  });

  it('borra el recurso entero con mode all y recorta con following sobre la primera', () => {
    const source = fixture('zoho-exceptions.ics');
    assert.equal(applyDelete(source.ics, '20251022T140000Z', 'all', Date.UTC(2026, 9, 9), MADRID), null);
    assert.equal(applyDelete(source.ics, '20250910T140000Z', 'following', Date.UTC(2026, 9, 9), MADRID), null);
  });

  it('applyMove desplaza un día entero manteniendo duración y VALUE=DATE', () => {
    const source = fixture('zoho-allday.ics');
    const result = applyMove(
      source.ics,
      null,
      fromDayKey('2026-10-11', MADRID),
      fromDayKey('2026-10-14', MADRID),
      'all',
      Date.UTC(2026, 9, 9),
      () => 'nuevo',
      MADRID,
    );
    assert.match(result.ics, /VALUE=DATE/);
    const occurrences = expandResource(cal, inline('moved.ics', result.ics), {
      start: fromDayKey('2026-10-11', MADRID),
      end: fromDayKey('2026-10-15', MADRID),
    }, MADRID);
    assert.equal(occurrences.length, 1);
    assert.equal(occurrences[0]?.allDay, true);
    assert.equal(occurrences[0]?.start, fromDayKey('2026-10-11', MADRID));
    assert.equal(occurrences[0]?.end, fromDayKey('2026-10-14', MADRID));
  });
});

describe('splitCalendar y joinCalendar', () => {
  it('divide por UID con su VTIMEZONE y vuelve a unir sin duplicar zonas', () => {
    const splits = splitCalendar(fixture('multi.ics').ics);
    assert.equal(splits.length, 3);
    assert.deepEqual(splits.map((s) => s.uid).sort(), ['multi-a@memento', 'multi-b@memento', 'multi-c@memento']);
    for (const split of splits) {
      assert.equal(uidOf(split.ics), split.uid);
    }
    // Los eventos con TZID llevan su VTIMEZONE; el de día entero no usa ninguno.
    assert.match(splits.find((s) => s.uid === 'multi-a@memento')?.ics ?? '', /TZID:Europe\/Madrid/);
    assert.match(splits.find((s) => s.uid === 'multi-b@memento')?.ics ?? '', /TZID:Europe\/Amsterdam/);
    assert.doesNotMatch(splits.find((s) => s.uid === 'multi-c@memento')?.ics ?? '', /TZID:/);
    const series = splits.find((s) => s.uid === 'multi-b@memento');
    assert.ok(series !== undefined);
    assert.equal((series.ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);

    const joined = joinCalendar(splits.map((s) => s.ics), 'Todo');
    assert.match(joined, /X-WR-CALNAME:Todo/);
    assert.equal((joined.match(/BEGIN:VTIMEZONE/g) ?? []).length, 2);
    assert.equal((joined.match(/BEGIN:VEVENT/g) ?? []).length, 4);
  });
});

describe('errores y casos límite', () => {
  it('con texto basura expandResource devuelve [] y applyEdit lanza IcsError', () => {
    const garbage = inline('bad.ics', 'esto no es un calendario');
    assert.deepEqual(expandResource(cal, garbage, { start: 0, end: 4_102_444_800_000 }, MADRID), []);

    assert.throws(
      () => applyEdit('basura', null, baseDraft(), 'all', 0, () => 'x'),
      (error: unknown) => error instanceof IcsError && error.href === null,
    );
  });

  it('lanza IcsError cuando el recurrenceId no corresponde a ninguna ocurrencia', () => {
    const source = fixture('zoho-exceptions.ics');
    assert.throws(
      () => applyEdit(source.ics, '20990101T000000Z', baseDraft(), 'single', 0, () => 'x'),
      (error: unknown) => error instanceof IcsError && /vuelve a sincronizar/.test(error.message),
    );
    assert.throws(
      () => applyEdit(source.ics, '20990101T000000Z', baseDraft(), 'all', 0, () => 'x'),
      (error: unknown) => error instanceof IcsError,
    );
    assert.throws(
      () => draftFor(cal, source, '20990101T000000Z', MADRID),
      (error: unknown) => error instanceof IcsError,
    );
  });

  it('lee líneas plegadas y CRLF, y desescapa el texto de DESCRIPTION', () => {
    // La fixture tiene un SUMMARY plegado; ical.js lo une.
    const folded = expandResource(cal, fixture('zoho-single.ics'), {
      start: fromDayKey('2026-10-14', MADRID),
      end: fromDayKey('2026-10-15', MADRID),
    }, MADRID);
    assert.equal(folded[0]?.title, 'Cita médica en un evento con un título bastante largo para comprobar el plegado de líneas a setenta y cinco octetos');

    const escaped = inline(
      'escaped.ics',
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Memento//Test//ES',
        'BEGIN:VEVENT',
        'UID:escaped@memento',
        'DTSTART;TZID=Europe/Madrid:20261012T090000',
        'DTEND;TZID=Europe/Madrid:20261012T100000',
        'SUMMARY:Escapes',
        'DESCRIPTION:Línea 1\\nLínea 2\\, con coma',
        'LOCATION:Calle 1\\, Madrid',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n') + '\r\n',
    );
    const occurrences = expandResource(cal, escaped, {
      start: fromDayKey('2026-10-12', MADRID),
      end: fromDayKey('2026-10-13', MADRID),
    }, MADRID);
    assert.equal(occurrences[0]?.description, 'Línea 1\nLínea 2, con coma');
    assert.equal(occurrences[0]?.location, 'Calle 1, Madrid');
  });
});
