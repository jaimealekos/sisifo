// Pruebas del idioma del proceso principal de Sísifo: inglés con parámetros y vuelta al castellano.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../suite-ui/src/i18n/index.ts';
import { t } from '../src/i18n/index.ts';

afterEach(() => setLanguage('es'));

test('la suite en inglés traduce textos con parámetros y vuelve al castellano', () => {
  setLanguage('en');
  assert.equal(t('Abrir {name}', { name: 'Memento' }), 'Open Memento');
  assert.equal(
    t('La app no arrancó dentro de Sísifo en {ms} ms: {error}', { ms: 500, error: 'ocupado' }),
    'The app did not start inside Sísifo within 500 ms: ocupado',
  );
  setLanguage('es');
  assert.equal(t('Abrir {name}', { name: 'Memento' }), 'Abrir Memento');
});
