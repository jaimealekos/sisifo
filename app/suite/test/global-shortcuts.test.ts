// Pruebas de los atajos globales: normalización, captura desde el teclado, estados previos
// al registro y registro con una API falsa (sin Electron).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acceleratorFromKey,
  globalShortcutAction,
  applyShortcuts,
  checkShortcuts,
  normalizeAccelerator,
} from '../src/global-shortcuts.ts';
import type { GlobalShortcutApi } from '../src/global-shortcuts.ts';

function fakeApi(taken: readonly string[] = []): GlobalShortcutApi & {
  calls: string[];
  press(accelerator: string): void;
} {
  const calls: string[] = [];
  const callbacks = new Map<string, () => void>();
  return {
    calls,
    register(accelerator, callback) {
      calls.push(`register:${accelerator}`);
      if (taken.includes(accelerator)) return false;
      callbacks.set(accelerator, callback);
      return true;
    },
    unregisterAll() {
      calls.push('unregisterAll');
    },
    isRegistered(accelerator) {
      return callbacks.has(accelerator);
    },
    press(accelerator) {
      callbacks.get(accelerator)?.();
    },
  };
}

test('normalizeAccelerator ordena modificadores y valida la tecla', () => {
  assert.equal(normalizeAccelerator('Ctrl+Alt+Shift+1'), 'Ctrl+Alt+Shift+1');
  assert.equal(normalizeAccelerator('shift+alt+ctrl+KeyG'), 'Ctrl+Alt+Shift+G');
  assert.equal(normalizeAccelerator('Alt+F5'), 'Alt+F5');
  assert.equal(normalizeAccelerator('Ctrl+Space'), 'Ctrl+Space');
  assert.equal(normalizeAccelerator('Win+Ctrl+Home'), 'Ctrl+Super+Home');
  assert.equal(normalizeAccelerator(''), null);
  assert.equal(normalizeAccelerator('Ctrl'), null);
  assert.equal(normalizeAccelerator('Shift+G'), null);
  assert.equal(normalizeAccelerator('Ctrl+Alt+NoExiste'), null);
});

test('acceleratorFromKey toma la tecla por code y exige Ctrl o Alt', () => {
  const base = { key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  assert.equal(
    acceleratorFromKey({ ...base, code: 'Digit1', ctrlKey: true, altKey: true, shiftKey: true }),
    'Ctrl+Alt+Shift+1',
  );
  assert.equal(acceleratorFromKey({ ...base, code: 'KeyG', ctrlKey: true }), 'Ctrl+G');
  assert.equal(acceleratorFromKey({ ...base, code: 'F5', altKey: true }), 'Alt+F5');
  assert.equal(acceleratorFromKey({ ...base, code: 'Space', ctrlKey: true }), 'Ctrl+Space');
  assert.equal(acceleratorFromKey({ ...base, code: 'KeyG', shiftKey: true }), null);
  assert.equal(acceleratorFromKey({ ...base, code: 'ControlLeft', ctrlKey: true }), null);
});

test('Ctrl+Alt sin Mayús ni Win es AltGr y checkShortcuts lo marca', () => {
  const accelerator = acceleratorFromKey({
    key: '2',
    code: 'Digit2',
    ctrlKey: true,
    altKey: true,
    shiftKey: false,
    metaKey: false,
  });
  assert.equal(accelerator, 'Ctrl+Alt+2');
  assert.equal(checkShortcuts({ gmail: accelerator ?? '' }).gmail, 'altgr');
});

test('checkShortcuts distingue off, invalid, duplicate y ok', () => {
  const statuses = checkShortcuts({
    a: 'Ctrl+Alt+Shift+1',
    b: 'Ctrl+Alt+Shift+1',
    c: '',
    d: 'Ctrl+Shift',
    e: 'Ctrl+Alt+2',
    f: 'Alt+F5',
  });
  assert.equal(statuses.a, 'duplicate');
  assert.equal(statuses.b, 'duplicate');
  assert.equal(statuses.c, 'off');
  assert.equal(statuses.d, 'invalid');
  assert.equal(statuses.e, 'altgr');
  assert.equal(statuses.f, 'ok');
});

test('applyShortcuts vacía, registra los ok y llama a onPress con el id', () => {
  const api = fakeApi();
  const pressed: string[] = [];
  const statuses = applyShortcuts(
    api,
    { a: 'Ctrl+Alt+Shift+1', b: 'Ctrl+Alt+Shift+2', c: '', d: 'Ctrl+Shift' },
    (id) => pressed.push(id),
  );
  assert.deepEqual(api.calls, [
    'unregisterAll',
    'register:Ctrl+Alt+Shift+1',
    'register:Ctrl+Alt+Shift+2',
  ]);
  assert.deepEqual(statuses, { a: 'ok', b: 'ok', c: 'off', d: 'invalid' });
  api.press('Ctrl+Alt+Shift+2');
  assert.deepEqual(pressed, ['b']);
});

test('applyShortcuts marca taken si register devuelve false', () => {
  const api = fakeApi(['Ctrl+Alt+Shift+1']);
  const statuses = applyShortcuts(api, { a: 'Ctrl+Alt+Shift+1', b: 'Ctrl+Alt+Shift+2' }, () => {});
  assert.equal(statuses.a, 'taken');
  assert.equal(statuses.b, 'ok');
});

test('applyShortcuts no registra los atajos repetidos', () => {
  const api = fakeApi();
  const statuses = applyShortcuts(
    api,
    { a: 'Ctrl+Alt+Shift+1', b: 'Alt+Ctrl+Shift+1' },
    () => {},
  );
  assert.deepEqual(api.calls, ['unregisterAll']);
  assert.equal(statuses.a, 'duplicate');
  assert.equal(statuses.b, 'duplicate');
});

test('acceleratorFromKey ignora el carácter que da la distribución (Mayús+2 = " en español)', () => {
  const event = { key: '"', code: 'Digit2', ctrlKey: true, altKey: true, shiftKey: true, metaKey: false };
  assert.equal(acceleratorFromKey(event), 'Ctrl+Alt+Shift+2');
});

test('applyShortcuts marca invalid si register lanza excepción y sigue con el resto', () => {
  const api = fakeApi();
  const throwing: GlobalShortcutApi = {
    ...api,
    register(accelerator, callback) {
      if (accelerator === 'Ctrl+Alt+Shift+€') throw new Error('Failed to parse accelerator');
      return api.register(accelerator, callback);
    },
  };
  const statuses = applyShortcuts(throwing, { a: 'Ctrl+Alt+Shift+€', b: 'Ctrl+Alt+Shift+2' }, () => {});
  assert.equal(statuses.a, 'invalid');
  assert.equal(statuses.b, 'ok');
});

test('globalShortcutAction oculta solo si la ventana está delante con esa misma app', () => {
  const front = { visible: true, minimized: false, focused: true, activeApp: 'gmail' };
  assert.equal(globalShortcutAction(front, 'gmail'), 'hide');
  assert.equal(globalShortcutAction(front, 'memento'), 'show');
  assert.equal(globalShortcutAction({ ...front, focused: false }, 'gmail'), 'show');
  assert.equal(globalShortcutAction({ ...front, minimized: true }, 'gmail'), 'show');
  assert.equal(globalShortcutAction({ ...front, visible: false }, 'gmail'), 'show');
});
