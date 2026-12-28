import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from '../src/i18n/index.ts';
import { trayMenuModel } from '../src/tray.ts';

function labelsOf(entries: ReturnType<typeof trayMenuModel>): string[] {
  return entries.map((entry) => ('label' in entry ? entry.label : ''));
}

test('inglés: textos con parámetros y menú, y vuelve a castellano', () => {
  setLanguage('en');
  try {
    assert.equal(
      t('No se pudo conectar con {host}: {detail}.', { host: 'calendar.example', detail: 'timeout' }),
      'Could not connect to calendar.example: timeout.',
    );
    const labels = labelsOf(trayMenuModel([]));
    assert.equal(labels[0], 'Open Memento');
    assert.equal(labels.at(-1), 'Quit');
  } finally {
    setLanguage('es');
  }
  assert.equal(
    t('No se pudo conectar con {host}: {detail}.', { host: 'calendar.example', detail: 'timeout' }),
    'No se pudo conectar con calendar.example: timeout.',
  );
  assert.equal(labelsOf(trayMenuModel([]))[0], 'Abrir Memento');
});
