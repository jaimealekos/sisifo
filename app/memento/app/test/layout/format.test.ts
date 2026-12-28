import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import type { Occurrence } from '@memento/core';
import {
  dayTitle,
  monthTitle,
  rangeLabel,
  relativeDayLabel,
  timeLabel,
  weekTitle,
  weekdayShort,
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

describe('format', () => {
  it('monthTitle capitaliza el mes', () => {
    assert.equal(monthTitle(at(2026, 10, 14, 12), MADRID), 'Octubre 2026');
  });

  it('weekTitle cubre mismo mes, distinto mes y distinto año', () => {
    assert.equal(weekTitle(at(2026, 10, 14, 12), MADRID), '12 – 18 oct 2026');
    assert.equal(weekTitle(at(2026, 9, 30, 12), MADRID), '28 sept – 4 oct 2026');
    assert.equal(weekTitle(at(2026, 12, 30, 12), MADRID), '28 dic 2026 – 3 ene 2027');
  });

  it('dayTitle y weekdayShort en castellano', () => {
    assert.equal(dayTitle(at(2026, 10, 14, 12), MADRID), 'Miércoles, 14 de octubre de 2026');
    assert.equal(weekdayShort(0), 'lun');
    assert.equal(weekdayShort(6), 'dom');
  });

  it('timeLabel usa 24 h sin cero a la izquierda', () => {
    assert.equal(timeLabel(at(2026, 10, 14, 9, 5), MADRID), '9:05');
    assert.equal(timeLabel(at(2026, 10, 14, 21, 30), MADRID), '21:30');
  });

  it('rangeLabel distingue todo el día, mismo día y varios días', () => {
    const allDay = occ({ key: 'a', allDay: true, start: at(2026, 10, 10), end: at(2026, 10, 13) });
    assert.equal(rangeLabel(allDay, MADRID), '10 – 12 oct');

    const singleAllDay = occ({ key: 'd', allDay: true, start: at(2026, 10, 14), end: at(2026, 10, 15) });
    assert.equal(rangeLabel(singleAllDay, MADRID), 'Todo el día');

    const single = occ({ key: 'b', start: at(2026, 10, 14, 9), end: at(2026, 10, 14, 10, 30) });
    assert.equal(rangeLabel(single, MADRID), '9:00 – 10:30');

    const crossing = occ({ key: 'c', start: at(2026, 10, 14, 21), end: at(2026, 10, 15, 2) });
    assert.equal(rangeLabel(crossing, MADRID), '14 oct 21:00 – 15 oct 2:00');
  });

  it('relativeDayLabel resuelve hoy, mañana, ayer y el resto', () => {
    const now = at(2026, 10, 14, 9);
    assert.equal(relativeDayLabel(at(2026, 10, 14), now, MADRID), 'Hoy');
    assert.equal(relativeDayLabel(at(2026, 10, 15), now, MADRID), 'Mañana');
    assert.equal(relativeDayLabel(at(2026, 10, 13), now, MADRID), 'Ayer');
    assert.equal(relativeDayLabel(at(2026, 10, 15, 23), at(2026, 10, 13, 8), MADRID), 'jue 15 oct');
  });
});
