import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc } from '@memento/core';
import { dayTitle, monthTitle, relativeDayLabel } from '../src/layout/index.ts';
import { setLanguage, t } from '../src/i18n/index.ts';

const MADRID = 'Europe/Madrid';

function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

test('inglés: textos con parámetros y fechas, y vuelve a castellano', () => {
  setLanguage('en');
  try {
    assert.equal(t('Se guardará como «{title}»', { title: 'Cena' }), 'It will be saved as “Cena”');
    assert.equal(monthTitle(at(2026, 10, 14, 12), MADRID), 'October 2026');
    assert.equal(dayTitle(at(2026, 10, 14, 12), MADRID), 'Wednesday, 14 October 2026');
    assert.equal(relativeDayLabel(at(2026, 10, 15), at(2026, 10, 14, 9), MADRID), 'Tomorrow');
    assert.equal(t('Todo el día'), 'All day');
  } finally {
    setLanguage('es');
  }
  assert.equal(t('Se guardará como «{title}»', { title: 'Cena' }), 'Se guardará como «Cena»');
  assert.equal(dayTitle(at(2026, 10, 14, 12), MADRID), 'Miércoles, 14 de octubre de 2026');
});
