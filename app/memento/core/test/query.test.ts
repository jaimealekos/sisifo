import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CalendarConfig, StoredResource } from '../src/model.ts';
import { CacheStore } from '../src/store/index.ts';
import { Query } from '../src/query.ts';

const TZ = 'UTC';

const cal = (id: string, color: string, opts: { hidden?: boolean; order?: number } = {}): CalendarConfig => ({
  id,
  accountId: null,
  kind: 'ics',
  url: `https://example.test/${id}/`,
  name: id,
  color,
  group: 'mine',
  readOnly: false,
  hidden: opts.hidden ?? false,
  order: opts.order ?? 0,
  highlighted: false,
  localOverrides: [],
});

/** Construye un VCALENDAR con un VEVENT a partir de sus líneas de propiedad. */
const event = (uid: string, summary: string, props: string[]): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Memento//Test//ES',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTAMP:20260101T000000Z',
    `SUMMARY:${summary}`,
    ...props,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n';

const resource = (href: string, ics: string, etag = 'e1'): StoredResource => ({ href, etag, ics });

const dayRange = (year: number, month: number, day: number): { start: number; end: number } => ({
  start: Date.UTC(year, month - 1, day),
  end: Date.UTC(year, month - 1, day + 1),
});

/** Instante → sello UTC de iCalendar (`YYYYMMDDTHHMMSSZ`). */
const utcStamp = (t: number): string => {
  const d = new Date(t);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`
    + `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
};

async function withStore(fn: (store: CacheStore) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'memento-query-'));
  try {
    await fn(await CacheStore.open(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Recurso cuyo `ics` incrementa un contador al leerse: espía de la expansión. */
function spiedResource(href: string, ics: string, counter: { reads: number }): StoredResource {
  const res = { href, etag: 'e1' } as unknown as StoredResource;
  Object.defineProperty(res, 'ics', {
    enumerable: true,
    configurable: true,
    get: () => {
      counter.reads += 1;
      return ics;
    },
  });
  return res;
}

describe('Query: criterios de aceptación', () => {
  it('1. occurrences excluye calendarios ocultos salvo includeHidden', async () => {
    await withStore(async (store) => {
      await store.putResource('visible', resource('a.ics', event('a', 'Visible', ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z'])));
      await store.putResource('oculto', resource('b.ics', event('b', 'Oculto', ['DTSTART:20261014T100000Z', 'DTEND:20261014T110000Z'])));
      const query = new Query(store, () => [cal('visible', '#ff0000'), cal('oculto', '#00ff00', { hidden: true, order: 1 })], () => TZ);
      const range = dayRange(2026, 10, 14);
      assert.deepEqual(query.occurrences(range).map((occ) => occ.uid), ['a']);
      assert.deepEqual(query.occurrences(range, true).map((occ) => occ.uid).sort(), ['a', 'b']);
    });
  });

  it('2. un día entero va antes que un evento de las 08:00 del mismo día', async () => {
    await withStore(async (store) => {
      await store.putResource('c', resource('t.ics', event('t', 'Timed', ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z'])));
      await store.putResource('c', resource('a.ics', event('a', 'All day', ['DTSTART;VALUE=DATE:20261014', 'DTEND;VALUE=DATE:20261015'])));
      const query = new Query(store, () => [cal('c', '#123456')], () => TZ);
      const result = query.occurrences(dayRange(2026, 10, 14));
      assert.deepEqual(result.map((occ) => occ.uid), ['a', 't']);
      assert.equal(result[0]?.allDay, true);
      assert.equal(result[1]?.allDay, false);
    });
  });

  it('3. density limita a 3 colores por orden de calendario', async () => {
    await withStore(async (store) => {
      const colors = ['#111111', '#222222', '#333333', '#444444'];
      for (let i = 1; i <= 4; i += 1) {
        await store.putResource(`c${i}`, resource(`${i}.ics`, event(`${i}`, `E${i}`, ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z'])));
      }
      const query = new Query(store, () => colors.map((color, i) => cal(`c${i + 1}`, color, { order: i })), () => TZ);
      const density = query.density(dayRange(2026, 10, 14));
      assert.deepEqual(density['2026-10-14'], ['#111111', '#222222', '#333333']);
    });
  });

  it('3b. un evento de 3 días marca los 3 días', async () => {
    await withStore(async (store) => {
      await store.putResource('c', resource('m.ics', event('m', 'Multi', ['DTSTART;VALUE=DATE:20261014', 'DTEND;VALUE=DATE:20261017'])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const range = { start: Date.UTC(2026, 9, 14), end: Date.UTC(2026, 9, 18) };
      const density = query.density(range);
      assert.deepEqual(Object.keys(density).sort(), ['2026-10-14', '2026-10-15', '2026-10-16']);
      assert.deepEqual(density['2026-10-14'], ['#ff0000']);
    });
  });

  it('4. no re-expande si la caché no cambia; sí tras putResource', async () => {
    await withStore(async (store) => {
      const counter = { reads: 0 };
      const ics = event('a', 'Visible', ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z']);
      await store.putResource('c', spiedResource('a.ics', ics, counter));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const range = dayRange(2026, 10, 14);

      counter.reads = 0;
      query.occurrences(range);
      assert.equal(counter.reads, 1);

      query.occurrences(range);
      assert.equal(counter.reads, 1, 'una caché sin cambios no vuelve a expandir');

      await store.putResource('c', spiedResource('a.ics', ics, counter));
      counter.reads = 0;
      query.occurrences(range);
      assert.equal(counter.reads, 1, 'tras putResource vuelve a expandir');
    });
  });

  it('5. search encuentra «Reunión quincenal» una sola vez (la próxima ocurrencia)', async () => {
    await withStore(async (store) => {
      await store.putResource('c', resource('r.ics', event('reunion-1', 'Reunión quincenal', [
        'DTSTART:20261007T080000Z',
        'DTEND:20261007T090000Z',
        'RRULE:FREQ=WEEKLY;COUNT=5',
      ])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const result = query.search('reunion', Date.UTC(2026, 9, 15));
      assert.equal(result.length, 1);
      assert.equal(result[0]?.uid, 'reunion-1');
      assert.equal(result[0]?.start, Date.UTC(2026, 9, 21, 8));
    });
  });

  it('6. search sin coincidencias o vacía devuelve []', async () => {
    await withStore(async (store) => {
      await store.putResource('c', resource('a.ics', event('a', 'Reunión', ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z'])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const now = Date.UTC(2026, 9, 15);
      assert.deepEqual(query.search('zzz', now), []);
      assert.deepEqual(query.search('', now), []);
    });
  });

  it('7. dueAlarms emite fireAt dentro de (from, to] y excluye canceladas', async () => {
    await withStore(async (store) => {
      const alarm = ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:Recordatorio', 'END:VALARM'];
      await store.putResource('c', resource('a.ics', event('a', 'Reunión', ['DTSTART:20261014T100000Z', 'DTEND:20261014T110000Z', ...alarm])));
      await store.putResource('c', resource('x.ics', event('x', 'Cancelada', ['STATUS:CANCELLED', 'DTSTART:20261014T100000Z', 'DTEND:20261014T110000Z', ...alarm])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const due = query.dueAlarms(Date.UTC(2026, 9, 14, 9, 30), Date.UTC(2026, 9, 14, 10, 0));
      assert.equal(due.length, 1);
      assert.equal(due[0]?.fireAt, Date.UTC(2026, 9, 14, 9, 45));
      assert.equal(due[0]?.key, `${due[0]?.occurrence.key}|15`);
      assert.deepEqual(query.dueAlarms(Date.UTC(2026, 9, 14, 9, 0), Date.UTC(2026, 9, 14, 9, 30)), []);
      assert.deepEqual(query.dueAlarms(Date.UTC(2026, 9, 14, 9, 45), Date.UTC(2026, 9, 14, 10, 0)), []);
    });
  });

  it('8. search devuelve como mucho 50 resultados', async () => {
    await withStore(async (store) => {
      const base = Date.UTC(2026, 10, 1, 8);
      for (let i = 0; i < 60; i += 1) {
        const start = base + i * 3_600_000;
        await store.putResource('c', resource(`e${i}.ics`, event(`e${i}`, `Evento ${i}`, [
          `DTSTART:${utcStamp(start)}`,
          `DTEND:${utcStamp(start + 3_600_000)}`,
        ])));
      }
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const result = query.search('evento', Date.UTC(2026, 9, 15));
      assert.equal(result.length, 50);
      assert.equal(result[0]?.start, Date.UTC(2026, 10, 1, 8));
    });
  });

  it('9. search ordena las series con solo ocurrencias pasadas de más reciente a más antigua', async () => {
    await withStore(async (store) => {
      await store.putResource('c', resource('r1.ics', event('reunion-1', 'Reunión uno', [
        'DTSTART:20261001T080000Z',
        'DTEND:20261001T090000Z',
        'RRULE:FREQ=WEEKLY;COUNT=3',
      ])));
      await store.putResource('c', resource('r2.ics', event('reunion-2', 'Reunión dos', [
        'DTSTART:20261003T080000Z',
        'DTEND:20261003T090000Z',
        'RRULE:FREQ=WEEKLY;COUNT=2',
      ])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const result = query.search('reunion', Date.UTC(2026, 9, 20));
      assert.deepEqual(result.map((occ) => occ.uid), ['reunion-1', 'reunion-2']);
      assert.deepEqual(result.map((occ) => occ.start), [Date.UTC(2026, 9, 15, 8), Date.UTC(2026, 9, 10, 8)]);
    });
  });

  it('10. search y density excluyen calendarios ocultos', async () => {
    await withStore(async (store) => {
      await store.putResource('visible', resource('v.ics', event('v', 'Visible', ['DTSTART:20261015T080000Z', 'DTEND:20261015T090000Z'])));
      await store.putResource('oculto', resource('h.ics', event('h', 'Reunión secreta', ['DTSTART:20261014T080000Z', 'DTEND:20261014T090000Z'])));
      const query = new Query(store, () => [cal('visible', '#111111'), cal('oculto', '#222222', { hidden: true, order: 1 })], () => TZ);
      assert.deepEqual(query.search('secreta', Date.UTC(2026, 9, 15)), []);
      const range = { start: Date.UTC(2026, 9, 14), end: Date.UTC(2026, 9, 16) };
      assert.deepEqual(Object.keys(query.density(range)), ['2026-10-15']);
    });
  });

  it('11. dueAlarms deduplica alarmas repetidas de una misma ocurrencia', async () => {
    await withStore(async (store) => {
      const alarm = ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:Recordatorio', 'END:VALARM'];
      await store.putResource('c', resource('a.ics', event('a', 'Reunión', [
        'DTSTART:20261014T100000Z',
        'DTEND:20261014T110000Z',
        ...alarm,
        ...alarm,
      ])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const due = query.dueAlarms(Date.UTC(2026, 9, 14, 9, 30), Date.UTC(2026, 9, 14, 10, 0));
      assert.equal(due.length, 1);
      assert.equal(due[0]?.fireAt, Date.UTC(2026, 9, 14, 9, 45));
    });
  });

  it('12. dueAlarms emite la alarma de un evento de día entero', async () => {
    await withStore(async (store) => {
      const alarm = ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:Recordatorio', 'END:VALARM'];
      await store.putResource('c', resource('a.ics', event('a', 'Todo el día', [
        'DTSTART;VALUE=DATE:20261020',
        'DTEND;VALUE=DATE:20261021',
        ...alarm,
      ])));
      const query = new Query(store, () => [cal('c', '#ff0000')], () => TZ);
      const due = query.dueAlarms(Date.UTC(2026, 9, 19, 23, 30), Date.UTC(2026, 9, 20, 0, 0));
      assert.equal(due.length, 1);
      assert.equal(due[0]?.fireAt, Date.UTC(2026, 9, 19, 23, 45));
      assert.equal(due[0]?.occurrence.allDay, true);
    });
  });
});
