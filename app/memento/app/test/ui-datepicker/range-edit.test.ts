import '../support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import {
  durationLabel,
  moveStart,
  parseTypedTime,
  setDay,
  setEnd,
  setTime,
  shiftPreset,
  timeOptions,
  toggleAllDay,
  type DateRange,
} from '../../src/datepicker/index.ts';

const MADRID = 'Europe/Madrid';
const NOW = at(2026, 10, 14, 10, 0);

/** Instante local en Madrid. */
function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

function range(start: number, end: number, allDay = false): DateRange {
  return { start, end, allDay };
}

test('moveStart conserva la duración', () => {
  const result = moveStart(range(at(2026, 10, 14, 10, 0), at(2026, 10, 14, 11, 30)), at(2026, 10, 16, 16, 0), MADRID);
  assert.equal(result.start, at(2026, 10, 16, 16, 0));
  assert.equal(result.end, at(2026, 10, 16, 17, 30));
});

test('setTime en «Fin» con hora anterior pasa al día siguiente', () => {
  const result = setTime(range(at(2026, 10, 14, 22, 0), at(2026, 10, 14, 23, 0)), 'end', 6, 0, MADRID);
  assert.equal(result.range.end, at(2026, 10, 15, 6, 0));
  assert.equal(result.rolledToNextDay, true);
  assert.equal(result.normalizedFrom, null);
});

test('toggleAllDay enciende y apaga con horas recordadas', () => {
  const on = toggleAllDay(range(at(2026, 10, 14, 22, 0), at(2026, 10, 15, 6, 0)), true, null, MADRID);
  assert.deepEqual(on, range(at(2026, 10, 14, 0, 0), at(2026, 10, 16, 0, 0), true));

  const off = toggleAllDay(on, false, null, MADRID);
  assert.deepEqual(off, range(at(2026, 10, 14, 9, 0), at(2026, 10, 15, 10, 0)));
});

test('toggleAllDay apagado recupera las horas recordadas', () => {
  const remembered = range(at(2026, 10, 14, 22, 0), at(2026, 10, 15, 6, 0));
  const off = toggleAllDay(range(at(2026, 10, 14, 0, 0), at(2026, 10, 16, 0, 0), true), false, remembered, MADRID);
  assert.deepEqual(off, remembered);
});

test('shiftPreset «week» cruza el cambio de hora sin mover la hora local', () => {
  const result = shiftPreset(range(at(2026, 10, 24, 10, 0), at(2026, 10, 24, 11, 0)), 'week', NOW, MADRID);
  assert.equal(result.start, at(2026, 10, 31, 10, 0));
  assert.equal(result.end, at(2026, 10, 31, 11, 0));
});

test('timeOptions en el día de 25 h repite las horas 2:00–2:45', () => {
  const options = timeOptions(range(at(2026, 10, 25, 10, 0), at(2026, 10, 25, 11, 0)), 'start', MADRID);
  assert.equal(options.length, 100);
  assert.equal(options.filter((option) => option.label.startsWith('2:')).length, 8);
  assert.ok(options.some((option) => option.label === '2:00 (2.ª)'));
});

test('timeOptions en el día de 23 h omite las horas que no existen', () => {
  const options = timeOptions(range(at(2026, 3, 29, 10, 0), at(2026, 3, 29, 11, 0)), 'start', MADRID);
  assert.equal(options.length, 92);
  assert.equal(options.some((option) => option.label.startsWith('2:')), false);
});

test('timeOptions en «Fin» mismo día empieza en el inicio con 0 min', () => {
  const options = timeOptions(range(at(2026, 10, 14, 10, 0), at(2026, 10, 14, 11, 0)), 'end', MADRID);
  assert.equal(options[0]!.label, '10:00');
  assert.equal(options[0]!.duration, '0 min');
});

test('timeOptions en «Fin» inserta un fin que no cae en cuarto', () => {
  const options = timeOptions(range(at(2026, 10, 14, 10, 0), at(2026, 10, 15, 9, 40)), 'end', MADRID);
  assert.ok(options.some((option) => option.label === '9:40'));
});

test('setDay mueve el inicio y arrastra el fin', () => {
  const result = setDay(range(at(2026, 10, 14, 10, 0), at(2026, 10, 14, 11, 30)), 'start', at(2026, 10, 16, 0, 0), MADRID);
  assert.equal(result.start, at(2026, 10, 16, 10, 0));
  assert.equal(result.end, at(2026, 10, 16, 11, 30));
});

test('setEnd fija el fin y avisa si cae otro día', () => {
  const result = setEnd(range(at(2026, 10, 14, 22, 0), at(2026, 10, 14, 23, 0)), at(2026, 10, 15, 6, 0), MADRID);
  assert.equal(result.range.end, at(2026, 10, 15, 6, 0));
  assert.equal(result.rolledToNextDay, true);
});

test('parseTypedTime entiende las formas admitidas', () => {
  assert.deepEqual(parseTypedTime('9'), { hour: 9, minute: 0 });
  assert.deepEqual(parseTypedTime('930'), { hour: 9, minute: 30 });
  assert.deepEqual(parseTypedTime('9:30'), { hour: 9, minute: 30 });
  assert.deepEqual(parseTypedTime('9.30'), { hour: 9, minute: 30 });
  assert.deepEqual(parseTypedTime('9h30'), { hour: 9, minute: 30 });
  assert.deepEqual(parseTypedTime('21h'), { hour: 21, minute: 0 });
  assert.equal(parseTypedTime('24:00'), null);
  assert.equal(parseTypedTime('9:60'), null);
  assert.equal(parseTypedTime('abc'), null);
});

test('durationLabel', () => {
  assert.equal(durationLabel(0), '0 min');
  assert.equal(durationLabel(45 * 60_000), '45 min');
  assert.equal(durationLabel(3_600_000), '1 h');
  assert.equal(durationLabel(75 * 60_000), '1 h 15 min');
});
