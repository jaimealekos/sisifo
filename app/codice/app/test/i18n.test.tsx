// Idioma de la interfaz: inglés con parámetros y fechas, y vuelta al castellano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from '../src/i18n/index.ts';
import { groupVersionsByDay } from '../src/dialogs/logic.ts';
import type { FileVersion } from '@codice/core';

test('i18n: en traduce textos con parámetros y fechas y vuelve a es', () => {
  setLanguage('en');
  try {
    assert.equal(t('Versión {version}', { version: '1.2' }), 'Version 1.2');
    assert.equal(t('No se encuentra el vault «{name}»', { name: 'Diario' }), 'Vault “Diario” not found');
    const now = new Date(2026, 9, 6, 12, 0);
    const version: FileVersion = {
      version: 1,
      path: 'nota.md',
      hash: 'h',
      size: 1,
      deleted: false,
      mtime: now.getTime() - 3 * 86_400_000,
      device: 'EQUIPO',
      seq: 1,
      createdAt: now.getTime() - 3 * 86_400_000,
    };
    assert.deepEqual(
      groupVersionsByDay([version], now).map((group) => group.label),
      ['3 October 2026'],
    );
  } finally {
    setLanguage('es');
  }
  assert.equal(t('Versión {version}', { version: '1.2' }), 'Versión 1.2');
});
