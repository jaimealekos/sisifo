// Idioma: con «en» los textos visibles con parámetros salen en inglés y se restaura el castellano.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../../suite-ui/src/i18n/index.ts';
import { unreadStatus } from '../src/policy.ts';

afterEach(() => {
  setLanguage('es');
});

test('con idioma inglés el estado de no leídos usa el plural traducido', () => {
  setLanguage('en');
  try {
    assert.deepEqual(unreadStatus(3), { badge: 'pending', detail: '3 unread' });
  } finally {
    setLanguage('es');
  }
});
