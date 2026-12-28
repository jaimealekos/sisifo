import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { layoutMonth, monthMatrix } from '../../src/layout/index.ts';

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

function octoberWeeks() {
  return monthMatrix(at(2026, 10, 14, 12), at(2026, 10, 14, 9), MADRID).weeks.map((w) => w.days);
}

describe('layoutMonth', () => {
  it('parte un evento de varios días que cruza de semana en dos colocaciones', () => {
    const holiday = occ({ key: 'h', allDay: true, start: at(2026, 10, 9), end: at(2026, 10, 13) });
    const { placements, hidden } = layoutMonth(octoberWeeks(), [holiday], 3, MADRID);
    const mine = placements.filter((p) => p.occurrence.key === 'h');
    assert.equal(mine.length, 2);

    const firstWeek = mine.find((p) => p.week === 1);
    assert.ok(firstWeek);
    assert.deepEqual(
      [firstWeek.col, firstWeek.span, firstWeek.continuesBefore, firstWeek.continuesAfter],
      [4, 3, false, true],
    );

    const secondWeek = mine.find((p) => p.week === 2);
    assert.ok(secondWeek);
    assert.deepEqual(
      [secondWeek.col, secondWeek.span, secondWeek.continuesBefore, secondWeek.continuesAfter],
      [0, 1, true, false],
    );
    assert.deepEqual(hidden, {});
  });

  it('con maxLanes 3 caben tres eventos y el cuarto se cuenta en hidden', () => {
    const weeks = octoberWeeks();
    const three = [9, 10, 11].map((h) =>
      occ({ key: `e${h}`, start: at(2026, 10, 14, h), end: at(2026, 10, 14, h + 1) }),
    );
    const filled = layoutMonth(weeks, three, 3, MADRID);
    assert.equal(filled.placements.length, 3);
    assert.deepEqual(filled.hidden, {});

    const four = [9, 10, 11, 12].map((h) =>
      occ({ key: `e${h}`, start: at(2026, 10, 14, h), end: at(2026, 10, 14, h + 1) }),
    );
    const overflow = layoutMonth(weeks, four, 3, MADRID);
    assert.equal(overflow.placements.length, 2);
    assert.equal(overflow.hidden['2026-10-14'], 2);
  });

  it('el multi-día ocupa el carril 0 aunque un evento con hora empiece antes', () => {
    const weeks = octoberWeeks();
    const multi = occ({ key: 'multi', allDay: true, start: at(2026, 10, 13), end: at(2026, 10, 16) });
    const timed = occ({ key: 'timed', start: at(2026, 10, 13, 8), end: at(2026, 10, 13, 9) });
    const { placements } = layoutMonth(weeks, [timed, multi], 3, MADRID);
    assert.equal(placements.find((p) => p.occurrence.key === 'multi')?.lane, 0);
    assert.equal(placements.find((p) => p.occurrence.key === 'timed')?.lane, 1);
  });

  it('no descarta un multi-día que desborda en un solo día: lo coloca en el resto', () => {
    const weeks = octoberWeeks();
    // El 13 (col 1) tiene 4 eventos y desborda; el 14 (col 2) solo 3 y cabe todo.
    const a = occ({ key: 'a', allDay: true, start: at(2026, 10, 13), end: at(2026, 10, 14) });
    const b = occ({ key: 'b', allDay: true, start: at(2026, 10, 13), end: at(2026, 10, 14) });
    const multi = occ({ key: 'm', start: at(2026, 10, 13, 22), end: at(2026, 10, 14, 2) });
    const c = occ({ key: 'c', start: at(2026, 10, 13, 9), end: at(2026, 10, 13, 10) });
    const d = occ({ key: 'd', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 10) });
    const e = occ({ key: 'e', start: at(2026, 10, 14, 11), end: at(2026, 10, 14, 12) });
    const { placements, hidden } = layoutMonth(weeks, [a, b, multi, c, d, e], 3, MADRID);

    const mine = placements.filter((p) => p.occurrence.key === 'm');
    assert.equal(mine.length, 1);
    assert.deepEqual(
      [mine[0]!.week, mine[0]!.col, mine[0]!.span, mine[0]!.lane],
      [2, 2, 1, 2],
    );
    assert.equal(mine[0]!.continuesBefore, true);
    assert.equal(mine[0]!.continuesAfter, false);
    assert.equal(hidden['2026-10-13'], 2);
  });

  it('con maxLanes 1 un día con dos eventos los oculta todos', () => {
    const weeks = octoberWeeks();
    const a = occ({ key: 'a', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 10) });
    const b = occ({ key: 'b', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 11) });
    const { placements, hidden } = layoutMonth(weeks, [a, b], 1, MADRID);
    assert.deepEqual(placements, []);
    assert.equal(hidden['2026-10-14'], 2);
  });

  it('sin ocurrencias devuelve listas vacías', () => {
    assert.deepEqual(layoutMonth(octoberWeeks(), [], 3, MADRID), { placements: [], hidden: {} });
  });

  it('sube un destacado tardío a un carril visible y recalcula el «+N»', () => {
    const weeks = octoberWeeks();
    const events = [9, 10, 11, 12].map((hour) =>
      occ({ key: `e${hour}`, start: at(2026, 10, 14, hour), end: at(2026, 10, 14, hour + 1) }),
    );
    const { placements, hidden } = layoutMonth(weeks, events, 3, MADRID, (o) => o.key === 'e12');

    const late = placements.find((p) => p.occurrence.key === 'e12');
    assert.ok(late, 'el destacado debe quedar visible');
    assert.deepEqual([late.week, late.col, late.lane], [2, 2, 1]);
    assert.deepEqual(
      placements.filter((p) => p.occurrence.key.startsWith('e')).map((p) => [p.occurrence.key, p.lane]),
      [['e9', 0], ['e12', 1]],
    );
    assert.equal(hidden['2026-10-14'], 2);
  });

  it('sin función de prioridad el resultado es idéntico al actual', () => {
    const weeks = octoberWeeks();
    const events = [9, 10, 11, 12].map((hour) =>
      occ({ key: `e${hour}`, start: at(2026, 10, 14, hour), end: at(2026, 10, 14, hour + 1) }),
    );
    assert.deepEqual(layoutMonth(weeks, events, 3, MADRID, () => false), layoutMonth(weeks, events, 3, MADRID));
  });

  it('un destacado no altera las barras de varios días', () => {
    const weeks = octoberWeeks();
    const multi = occ({ key: 'multi', allDay: true, start: at(2026, 10, 13), end: at(2026, 10, 16) });
    const events = [9, 10, 11, 12].map((hour) =>
      occ({ key: `e${hour}`, start: at(2026, 10, 14, hour), end: at(2026, 10, 14, hour + 1) }),
    );
    const { placements, hidden } = layoutMonth(weeks, [multi, ...events], 3, MADRID, (o) => o.key === 'e12');

    const bar = placements.find((p) => p.occurrence.key === 'multi');
    assert.ok(bar);
    assert.deepEqual([bar.lane, bar.col, bar.span], [0, 1, 3]);
    assert.equal(placements.find((p) => p.occurrence.key === 'e12')?.lane, 1);
    assert.equal(hidden['2026-10-14'], 3);
  });
});
