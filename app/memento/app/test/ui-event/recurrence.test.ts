import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { RecurrenceRule } from '@memento/core';
import { recurrenceText } from '../../src/event/index.ts';
import { MADRID, at } from './support.ts';

function rule(partial: Partial<RecurrenceRule>): RecurrenceRule {
  return {
    freq: 'DAILY',
    interval: 1,
    byDay: [],
    byMonthDay: null,
    bySetPos: null,
    until: null,
    count: null,
    raw: null,
    ...partial,
  };
}

describe('recurrenceText', () => {
  it('«Cada semana el martes»', () => {
    const start = at(2026, 10, 6, 10, 0);
    assert.equal(recurrenceText(rule({ freq: 'WEEKLY', byDay: ['TU'] }), start, MADRID), 'Cada semana el martes');
  });

  it('«Cada 2 semanas el lunes y el miércoles»', () => {
    const start = at(2026, 10, 5, 10, 0);
    const text = recurrenceText(rule({ freq: 'WEEKLY', interval: 2, byDay: ['MO', 'WE'] }), start, MADRID);
    assert.equal(text, 'Cada 2 semanas el lunes y el miércoles');
  });

  it('«Cada mes el día 14»', () => {
    const start = at(2026, 10, 14, 10, 0);
    assert.equal(recurrenceText(rule({ freq: 'MONTHLY', byMonthDay: 14 }), start, MADRID), 'Cada mes el día 14');
  });

  it('«Cada mes el segundo martes»', () => {
    const start = at(2026, 10, 13, 10, 0);
    const text = recurrenceText(rule({ freq: 'MONTHLY', bySetPos: { pos: 2, day: 'TU' } }), start, MADRID);
    assert.equal(text, 'Cada mes el segundo martes');
  });

  it('«Cada año el 14 de octubre»', () => {
    const start = at(2026, 10, 14, 10, 0);
    assert.equal(recurrenceText(rule({ freq: 'YEARLY' }), start, MADRID), 'Cada año el 14 de octubre');
  });

  it('«Cada día, 10 veces»', () => {
    const start = at(2026, 10, 9, 10, 0);
    assert.equal(recurrenceText(rule({ freq: 'DAILY', count: 10 }), start, MADRID), 'Cada día, 10 veces');
  });

  it('«Cada semana el martes, hasta el 31 dic 2026»', () => {
    const start = at(2026, 10, 6, 10, 0);
    const until = at(2026, 12, 31, 23, 59);
    const text = recurrenceText(rule({ freq: 'WEEKLY', byDay: ['TU'], until }), start, MADRID);
    assert.equal(text, 'Cada semana el martes, hasta el 31 dic 2026');
  });
});
