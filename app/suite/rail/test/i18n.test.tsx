// Pruebas del idioma del rail: inglés con parámetros y fecha, y vuelta al castellano.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '@suite/ui';
import { t } from '../src/i18n/index.ts';
import { formatBuiltAt } from '../src/AboutDialog.tsx';

afterEach(() => setLanguage('es'));

test('el rail en inglés traduce textos con parámetros y la fecha, y vuelve al castellano', () => {
  setLanguage('en');
  assert.equal(t('Cerrando {app}…', { app: 'Codice' }), 'Closing Codice…');
  assert.equal(formatBuiltAt('2026-10-10T18:42:00'), '10/10/2026');
  assert.equal(t('Escribe tu PIN'), 'Enter your PIN');
  assert.equal(t('Prueba otra vez en {time}', { time: '0:30' }), 'Try again in 0:30');
  assert.equal(t('Copia guardada en {file}', { file: 'x' }), 'Backup saved to x');
  assert.equal(t('No se pudo buscar en {app}', { app: 'Memento' }), 'Could not search Memento');
  assert.equal(t('Probar con datos de ejemplo'), 'Try with sample data');
  setLanguage('es');
  assert.equal(t('Cerrando {app}…', { app: 'Codice' }), 'Cerrando Codice…');
  assert.equal(formatBuiltAt('2026-10-10T18:42:00'), '10/10/2026');
  assert.equal(t('Escribe tu PIN'), 'Escribe tu PIN');
});
