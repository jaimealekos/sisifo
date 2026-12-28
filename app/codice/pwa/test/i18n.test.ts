// Idioma de la PWA: texto visible en inglés y vuelta a castellano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from '../src/i18n/index.ts';

test('i18n: en traduce un texto y vuelve a es', () => {
  setLanguage('en');
  try {
    assert.equal(t('Hay una versión nueva.'), 'A new version is available.');
  } finally {
    setLanguage('es');
  }
  assert.equal(t('Hay una versión nueva.'), 'Hay una versión nueva.');
});
