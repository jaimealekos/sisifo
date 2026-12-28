// Idioma del escritorio: mensajes con parámetros en inglés y vuelta a castellano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from '../src/i18n/index.ts';

test('i18n: en traduce textos con parámetros y vuelve a es', () => {
  setLanguage('en');
  try {
    assert.equal(
      t('No se pudo leer el enlace del vault «{folder}»: {detail}. Vuelve a intentarlo.', { folder: 'Notas', detail: 'EACCES' }),
      'Could not read the link for vault “Notas”: EACCES. Try again.',
    );
    assert.equal(t('{count} cambios sin subir', { count: 3 }), '3 changes to upload');
  } finally {
    setLanguage('es');
  }
  assert.equal(t('{count} cambios sin subir', { count: 3 }), '3 cambios sin subir');
});
