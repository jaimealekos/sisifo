// Pruebas del parche optimista de opciones en el rail.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOptionsPatch } from '../src/options-patch.ts';
import type { SuiteOptions } from '../../src/suite-preload.ts';

const BASE: SuiteOptions = {
  startWithWindows: true,
  colorScheme: 'dark',
  language: 'system',
  restartNeeded: false,
  globalShortcuts: { gmail: 'Ctrl+Alt+Shift+1' },
  shortcutStatus: {},
  apps: [
    { id: 'gmail', name: 'Correo', icon: 'mail', role: 'Correo web', enabled: true, setupLabel: 'Cuentas…' },
    { id: 'memento', name: 'Memento', icon: 'calendar-days', role: 'Agenda', enabled: true, setupLabel: null },
  ],
  pin: { enabled: false, idleMinutes: 5 },
  openWith: false,
};

test('applyOptionsPatch aplica enabledApps a apps[].enabled y conserva el resto', () => {
  const next = applyOptionsPatch(BASE, { enabledApps: { gmail: false }, colorScheme: 'light' });
  assert.equal(next.apps[0]?.enabled, false);
  assert.equal(next.apps[1]?.enabled, true);
  assert.equal(next.colorScheme, 'light');
  assert.deepEqual(next.globalShortcuts, BASE.globalShortcuts);
});

test('applyOptionsPatch fusiona atajos e ignora ids desconocidos', () => {
  const next = applyOptionsPatch(BASE, {
    enabledApps: { desconocida: false },
    globalShortcuts: { memento: 'Ctrl+Alt+Shift+2' },
  });
  assert.equal(next.apps[0]?.enabled, true);
  assert.deepEqual(next.globalShortcuts, { gmail: 'Ctrl+Alt+Shift+1', memento: 'Ctrl+Alt+Shift+2' });
});
