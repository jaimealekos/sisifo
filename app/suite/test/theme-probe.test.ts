// Pruebas de la lógica pura del tema: comparación de temas y decisión de envío.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackTheme, resolveThemeUpdate, sameTheme } from '../src/theme-probe.ts';
import type { SuiteTheme } from '../src/settings.ts';

const dark: SuiteTheme = { mode: 'dark', vars: { '--bg-primary': '#202020' } };
const light: SuiteTheme = { mode: 'light', vars: { '--bg-primary': '#ffffff' } };

test('fallbackTheme usa el tema guardado solo si coincide con el modo de Sísifo', () => {
  assert.deepEqual(fallbackTheme(light, 'light'), light);
  assert.deepEqual(fallbackTheme(dark, 'dark'), dark);
  assert.deepEqual(fallbackTheme(light, 'dark'), { mode: 'dark', vars: {} });
  assert.deepEqual(fallbackTheme(dark, 'light'), { mode: 'light', vars: {} });
  assert.deepEqual(fallbackTheme(null, 'light'), { mode: 'light', vars: {} });
  assert.deepEqual(fallbackTheme(undefined, 'dark'), { mode: 'dark', vars: {} });
});

test('sameTheme compara modo y variables', () => {
  assert.equal(sameTheme(dark, { mode: 'dark', vars: { '--bg-primary': '#202020' } }), true);
  assert.equal(sameTheme(dark, light), false);
  assert.equal(sameTheme(dark, { mode: 'dark', vars: {} }), false);
  assert.equal(sameTheme(undefined, undefined), true);
  assert.equal(sameTheme(dark, undefined), false);
});

test('resolveThemeUpdate descarta el tema si ya no es la app activa', () => {
  assert.deepEqual(resolveThemeUpdate('memento', 'codice', dark, dark, undefined, true), { action: 'discard' });
});

test('resolveThemeUpdate no envía ni persiste si el tema no cambió', () => {
  assert.deepEqual(resolveThemeUpdate('memento', 'memento', dark, dark, dark, false), { action: 'skip' });
});

test('resolveThemeUpdate persiste y envía el tema real cuando cambió', () => {
  assert.deepEqual(resolveThemeUpdate('memento', 'memento', light, dark, dark, false), {
    action: 'send',
    persist: light,
    message: light,
  });
});

test('resolveThemeUpdate con fallback no persiste y solo envía si se fuerza', () => {
  assert.deepEqual(resolveThemeUpdate('memento', 'memento', null, dark, undefined, false), { action: 'skip' });
  assert.deepEqual(resolveThemeUpdate('memento', 'memento', null, dark, undefined, true), {
    action: 'send',
    persist: null,
    message: dark,
  });
});
