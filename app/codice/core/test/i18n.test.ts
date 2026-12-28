// Idioma del núcleo: mensajes con parámetros en inglés y vuelta a castellano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../src/i18n/index.ts';
import { FileNotFoundError } from '../src/errors.ts';

test('i18n: en traduce un error con parámetros y vuelve a es', () => {
  setLanguage('en');
  try {
    assert.equal(new FileNotFoundError('nota.md').message, 'The file “nota.md” does not exist in the vault.');
  } finally {
    setLanguage('es');
  }
  assert.equal(new FileNotFoundError('nota.md').message, 'No existe el fichero «nota.md» en el vault.');
});
