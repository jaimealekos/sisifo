// Pruebas de la lógica de quitar y poner apps en caliente (contrato suite-opciones).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPS, enabledApps } from '../src/registry.ts';
import { shortcutAction } from '../src/shell.ts';
import { applyShortcuts } from '../src/global-shortcuts.ts';
import type { GlobalShortcutApi } from '../src/global-shortcuts.ts';
import {
  neighbourAfterRemoval,
  nextDisabledApps,
  parseSetupSelection,
  shortcutsForEnabled,
} from '../src/app-toggle.ts';

function fakeApi(): GlobalShortcutApi & { registered: string[] } {
  const registered: string[] = [];
  return {
    registered,
    register(accelerator) {
      registered.push(accelerator);
      return true;
    },
    unregisterAll() {},
    isRegistered: () => false,
  };
}

test('con Agenda quitada, Alt+2 y Ctrl+↓ saltan a Codice y su atajo global no se registra', () => {
  const disabled = ['memento'];
  const ids = enabledApps(APPS, disabled).map((entry) => entry.id);
  assert.deepEqual(ids, ['gmail', 'codice', 'todo', 'contactos']);

  assert.deepEqual(
    shortcutAction({ type: 'keyDown', key: '2', alt: true, control: false }, ids, 'gmail'),
    { kind: 'activate', id: 'codice' },
  );
  assert.deepEqual(
    shortcutAction({ type: 'keyDown', key: 'ArrowDown', alt: false, control: true }, ids, 'gmail'),
    { kind: 'activate', id: 'codice' },
  );

  const all = {
    gmail: 'Ctrl+Alt+Shift+1',
    memento: 'Ctrl+Alt+Shift+2',
    codice: 'Ctrl+Alt+Shift+3',
    todo: 'Ctrl+Alt+Shift+4',
  };
  const map = shortcutsForEnabled(APPS, disabled, all);
  assert.deepEqual(Object.keys(map), ['gmail', 'codice', 'todo']);
  const api = fakeApi();
  applyShortcuts(api, map, () => {});
  assert.deepEqual(api.registered, ['Ctrl+Alt+Shift+1', 'Ctrl+Alt+Shift+3', 'Ctrl+Alt+Shift+4']);
});

test('al quitar la activa se elige su vecina activa en el orden del registro', () => {
  const remaining = enabledApps(APPS, ['memento']);
  assert.equal(neighbourAfterRemoval(APPS, remaining, 'memento')?.id, 'codice');
  const remainingLast = enabledApps(APPS, ['contactos']);
  assert.equal(neighbourAfterRemoval(APPS, remainingLast, 'contactos')?.id, 'gmail');
});

test('quitar la última app se rechaza y ponerla la devuelve a la lista', () => {
  assert.equal(nextDisabledApps(APPS, ['memento', 'codice', 'todo', 'contactos'], { gmail: false }), null);
  assert.equal(
    nextDisabledApps(APPS, [], { gmail: false, memento: false, codice: false, todo: false, contactos: false }),
    null,
  );
  assert.deepEqual(nextDisabledApps(APPS, ['memento', 'codice', 'todo', 'contactos'], { memento: true }), ['codice', 'todo', 'contactos']);
  assert.deepEqual(nextDisabledApps(APPS, ['memento'], { desconocida: false, gmail: 'no' }), ['memento']);
});

test('parseSetupSelection exige apps conocidas, sin repetir y al menos una', () => {
  const known = APPS.map((entry) => entry.id);
  assert.deepEqual(parseSetupSelection({ apps: ['memento', 'gmail', 'gmail'], startWithWindows: true }, known), {
    apps: ['memento', 'gmail'],
    startWithWindows: true,
  });
  assert.equal(parseSetupSelection({ apps: [], startWithWindows: false }, known), null);
  assert.equal(parseSetupSelection({ apps: ['no-existe'], startWithWindows: false }, known), null);
  assert.equal(parseSetupSelection({ apps: ['gmail'], startWithWindows: 'no' }, known), null);
  assert.equal(parseSetupSelection(null, known), null);
});
