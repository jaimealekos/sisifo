import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { isAllDayBand, layoutTimed } from '../../src/layout/index.ts';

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

describe('layoutTimed', () => {
  it('reparte columnas en un solape transitivo', () => {
    const a = occ({ key: 'A', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 10) });
    const b = occ({ key: 'B', start: at(2026, 10, 14, 9, 30), end: at(2026, 10, 14, 11) });
    const c = occ({ key: 'C', start: at(2026, 10, 14, 10), end: at(2026, 10, 14, 10, 30) });
    const result = layoutTimed([at(2026, 10, 14)], [a, b, c], MADRID);
    const byKey = (k: string) => result.find((p) => p.occurrence.key === k);

    assert.equal(result.length, 3);
    assert.equal(byKey('A')?.column, 0);
    assert.equal(byKey('B')?.column, 1);
    assert.equal(byKey('C')?.column, 0);
    for (const placement of result) assert.equal(placement.columns, 2);
  });

  it('parte un evento que cruza medianoche por día', () => {
    const cross = occ({ key: 'x', start: at(2026, 10, 14, 23), end: at(2026, 10, 15, 1) });
    const result = layoutTimed([at(2026, 10, 14), at(2026, 10, 15)], [cross], MADRID);

    assert.equal(result.length, 2);
    const day0 = result.find((p) => p.dayIndex === 0);
    assert.ok(day0);
    assert.deepEqual([day0.top, day0.height], [1380, 60]);
    const day1 = result.find((p) => p.dayIndex === 1);
    assert.ok(day1);
    assert.deepEqual([day1.top, day1.height], [0, 60]);
  });

  it('aplica una altura mínima de 15 minutos', () => {
    const short = occ({ key: 's', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 9, 5) });
    const result = layoutTimed([at(2026, 10, 14)], [short], MADRID);
    assert.equal(result[0]?.height, 15);
  });

  it('usa minutos de reloj en el cambio horario', () => {
    const dst = occ({ key: 'd', start: at(2026, 10, 25, 2), end: at(2026, 10, 25, 4) });
    const result = layoutTimed([at(2026, 10, 25)], [dst], MADRID);
    assert.equal(result.length, 1);
    assert.deepEqual([result[0]?.top, result[0]?.height], [120, 120]);
  });

  it('ignora los eventos de día entero', () => {
    const allDay = occ({ key: 'a', allDay: true, start: at(2026, 10, 14), end: at(2026, 10, 15) });
    assert.deepEqual(layoutTimed([at(2026, 10, 14)], [allDay], MADRID), []);
  });

  it('excluye de la rejilla los eventos con hora de 24 h o más', () => {
    // Martes 10:00 → jueves 18:00: van a la franja de todo el día, no a la rejilla horaria.
    const long = occ({ key: 'l', start: at(2026, 10, 13, 10), end: at(2026, 10, 15, 18) });
    const days = [at(2026, 10, 13), at(2026, 10, 14), at(2026, 10, 15)];
    assert.deepEqual(layoutTimed(days, [long], MADRID), []);
    assert.equal(isAllDayBand(long), true);
    assert.equal(isAllDayBand(occ({ key: 's', start: at(2026, 10, 13, 10), end: at(2026, 10, 14, 9) })), false);
  });

  it('admite duración cero con altura mínima de 15 minutos', () => {
    const zero = occ({ key: 'z', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 9) });
    const result = layoutTimed([at(2026, 10, 14)], [zero], MADRID);
    assert.equal(result.length, 1);
    assert.deepEqual([result[0]?.top, result[0]?.height], [540, 15]);
  });

  it('nunca rebasa 1440 minutos al final del día', () => {
    const late = occ({ key: 'l', start: at(2026, 10, 14, 23, 50), end: at(2026, 10, 15, 0, 10) });
    const result = layoutTimed([at(2026, 10, 14), at(2026, 10, 15)], [late], MADRID);
    assert.equal(result.length, 2);
    for (const p of result) assert.ok(p.top + p.height <= 1440);
  });

  it('sin eventos devuelve una lista vacía', () => {
    assert.deepEqual(layoutTimed([at(2026, 10, 14)], [], MADRID), []);
  });
});
