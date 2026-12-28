import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locale, setLanguage, t } from '../src/i18n/index.ts';

test('inglés: texto con parámetros y locale, y vuelve a castellano', () => {
  setLanguage('en');
  try {
    assert.equal(t('Sin conexión con {host}.', { host: 'calendar.example' }), 'No connection to calendar.example.');
    assert.equal(locale(), 'en-GB');
  } finally {
    setLanguage('es');
  }
  assert.equal(t('Sin conexión con {host}.', { host: 'calendar.example' }), 'Sin conexión con calendar.example.');
  assert.equal(locale(), 'es-ES');
});
