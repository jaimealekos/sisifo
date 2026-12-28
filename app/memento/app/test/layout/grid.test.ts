import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayKey, zonedParts, zonedToUtc } from '@memento/core';
import type { Occurrence, TimeRange } from '@memento/core';
import {
  groupByDay,
  isMultiDayOrAllDay,
  monthMatrix,
  stepAnchor,
  viewRange,
} from '../../src/layout/index.ts';

const MADRID = 'Europe/Madrid';

function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

function occ(partial: Partial<Occurrence> & { start: number; end: number }): Occurrence {
  return {
    key: 'cal|x|',
    calendarId: 'cal',
    href: 'x',
    uid: 'u',
    recurrenceId: null,
    isRecurring: false,
    title: 'Evento',
    location: '',
    description: '',
    allDay: false,
    timezone: MADRID,
    status: 'confirmed',
    alarms: [],
    color: '#000000',
    readOnly: false,
    ...partial,
  };
}

const ANCHOR = at(2026, 10, 14, 12);

describe('viewRange', () => {
  it('month: lunes de la semana del día 1 más 42 días', () => {
    const range: TimeRange = viewRange('month', ANCHOR, MADRID);
    assert.deepEqual(range, { start: at(2026, 9, 28), end: at(2026, 11, 9) });
    // 42 días naturales; con el cambio horario de octubre no son 42 × 24 h exactas.
    const from = zonedParts(range.start, MADRID);
    const to = zonedParts(range.end, MADRID);
    const days = (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86_400_000;
    assert.equal(days, 42);
  });

  it('week: lunes a lunes siguiente', () => {
    assert.deepEqual(viewRange('week', ANCHOR, MADRID), { start: at(2026, 10, 12), end: at(2026, 10, 19) });
  });

  it('day: el día completo', () => {
    assert.deepEqual(viewRange('day', ANCHOR, MADRID), { start: at(2026, 10, 14), end: at(2026, 10, 15) });
  });

  it('agenda: 30 días desde la medianoche del ancla', () => {
    assert.deepEqual(viewRange('agenda', ANCHOR, MADRID), { start: at(2026, 10, 14), end: at(2026, 11, 13) });
  });

  it('week: la semana del cambio horario (25-oct-2026) va del lunes 19 al lunes 26', () => {
    assert.deepEqual(viewRange('week', at(2026, 10, 25, 12), MADRID), {
      start: at(2026, 10, 19),
      end: at(2026, 10, 26),
    });
  });
});

describe('stepAnchor', () => {
  it('month: el 31 de enero suma un mes y recorta a febrero', () => {
    const next = stepAnchor('month', at(2027, 1, 31, 12), 1, MADRID);
    const p = zonedParts(next, MADRID);
    assert.deepEqual([p.year, p.month, p.day], [2027, 2, 28]);
  });

  it('week, day y agenda desplazan 7, 1 y 30 días', () => {
    assert.equal(stepAnchor('week', ANCHOR, 1, MADRID), addDays(ANCHOR, 7, MADRID));
    assert.equal(stepAnchor('day', ANCHOR, -1, MADRID), addDays(ANCHOR, -1, MADRID));
    assert.equal(stepAnchor('agenda', ANCHOR, 2, MADRID), addDays(ANCHOR, 60, MADRID));
  });

  it('day conserva la hora local a través de los cambios horarios', () => {
    // 29-mar-2026 (adelanto) y 25-oct-2026 (retraso).
    assert.equal(stepAnchor('day', at(2026, 3, 29, 12), 1, MADRID), at(2026, 3, 30, 12));
    assert.equal(stepAnchor('day', at(2026, 3, 30, 12), -1, MADRID), at(2026, 3, 29, 12));
    assert.equal(stepAnchor('day', at(2026, 10, 25, 12), 1, MADRID), at(2026, 10, 26, 12));
    assert.equal(stepAnchor('day', at(2026, 10, 26, 12), -1, MADRID), at(2026, 10, 25, 12));
  });
});

describe('monthMatrix', () => {
  const now = at(2026, 10, 14, 9);
  const matrix = monthMatrix(ANCHOR, now, MADRID);

  it('devuelve 6 semanas de 7 días que empiezan el lunes 28 de septiembre', () => {
    assert.equal(matrix.weeks.length, 6);
    for (const week of matrix.weeks) assert.equal(week.days.length, 7);
    assert.equal(matrix.weeks[0]!.days[0]!.key, '2026-09-28');
  });

  it('marca inMonth solo en octubre y una única celda isToday', () => {
    const cells = matrix.weeks.flatMap((w) => w.days);
    const inMonth = cells.filter((c) => c.inMonth);
    assert.equal(inMonth.length, 31);
    assert.ok(inMonth.every((c) => c.key.startsWith('2026-10')));
    const today = cells.filter((c) => c.isToday);
    assert.equal(today.length, 1);
    assert.equal(today[0]!.key, '2026-10-14');
  });

  it('marca sábado y domingo como fin de semana', () => {
    const week0 = matrix.weeks[0]!.days;
    assert.deepEqual(week0.slice(0, 5).map((c) => c.isWeekend), [false, false, false, false, false]);
    assert.deepEqual(week0.slice(5, 7).map((c) => c.isWeekend), [true, true]);
  });

  it('numera las semanas ISO', () => {
    assert.equal(matrix.weeks[0]!.isoWeek, 40);
  });
});

describe('isMultiDayOrAllDay', () => {
  it('todo el día siempre es multi-día', () => {
    assert.equal(isMultiDayOrAllDay(occ({ key: 'a', allDay: true, start: at(2026, 10, 14), end: at(2026, 10, 15) }), MADRID), true);
  });

  it('con hora, abarca dos días naturales si termina en el día siguiente', () => {
    assert.equal(isMultiDayOrAllDay(occ({ key: 'b', start: at(2026, 10, 14, 23), end: at(2026, 10, 15, 1) }), MADRID), true);
  });

  it('con hora dentro del mismo día no lo es, y el fin exclusivo a medianoche tampoco', () => {
    assert.equal(isMultiDayOrAllDay(occ({ key: 'c', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 10) }), MADRID), false);
    assert.equal(isMultiDayOrAllDay(occ({ key: 'd', start: at(2026, 10, 14, 22), end: at(2026, 10, 15) }), MADRID), false);
  });
});

describe('groupByDay', () => {
  it('omite días sin eventos y repite el multi-día en cada día', () => {
    const range: TimeRange = { start: at(2026, 10, 12), end: at(2026, 10, 15) };
    const multi = occ({ key: 'm', allDay: true, start: at(2026, 10, 12), end: at(2026, 10, 14) });
    const timed = occ({ key: 't', start: at(2026, 10, 13, 9), end: at(2026, 10, 13, 10) });
    const groups = groupByDay([multi, timed], range, MADRID);
    assert.deepEqual(groups.map((g) => g.key), ['2026-10-12', '2026-10-13']);
    assert.deepEqual(groups[0]!.items.map((i) => i.key), ['m']);
    assert.deepEqual(groups[1]!.items.map((i) => i.key), ['m', 't']);
    assert.equal(dayKey(groups[0]!.day, MADRID), '2026-10-12');
  });

  it('sin ocurrencias devuelve una lista vacía', () => {
    assert.deepEqual(groupByDay([], { start: at(2026, 10, 12), end: at(2026, 10, 14) }, MADRID), []);
  });
});
