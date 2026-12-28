// Pruebas de los ajustes: valores por defecto ante ficheros corruptos, ida y vuelta
// y escritura con antirrebote sobre un fichero temporal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { DEFAULT_SETTINGS, createSettingsStore, parseSettings, readLanguageChoice, serializeSettings } from '../src/settings.ts';

async function tempFile(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sisifo-settings-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return join(root, 'sub', 'settings.json');
}

test('un fichero corrupto usa los valores por defecto con la bienvenida ya dada; el ausente deja la bienvenida pendiente', () => {
  assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.onboarded, false);
  for (const raw of ['{ esto no es json', '42']) {
    const settings = parseSettings(raw);
    assert.equal(settings.onboarded, true);
    assert.deepEqual(settings.disabledApps, []);
    assert.equal(settings.colorScheme, DEFAULT_SETTINGS.colorScheme);
  }
});

test('ajustes reales antiguos sin campos nuevos: onboarded true y todas las apps puestas', () => {
  const settings = parseSettings(
    JSON.stringify({
      window: { width: 1000, height: 700, maximized: false },
      activeApp: 'codice',
      globalShortcuts: { gmail: 'Ctrl+Alt+Shift+1' },
    }),
  );
  assert.equal(settings.onboarded, true);
  assert.deepEqual(settings.disabledApps, []);
});

test('solo un fichero existente con onboarded false explícito deja la bienvenida pendiente', () => {
  assert.equal(parseSettings(JSON.stringify({ onboarded: false })).onboarded, false);
  assert.equal(parseSettings(JSON.stringify({ onboarded: true })).onboarded, true);
  assert.equal(parseSettings(JSON.stringify({ onboarded: 'no' })).onboarded, true);
});

test('sin fichero (ENOENT) el almacén carga onboarded false y todas las apps', async (t) => {
  const file = await tempFile(t);
  const store = createSettingsStore(file);
  const loaded = await store.load();
  assert.equal(loaded.onboarded, false);
  assert.deepEqual(loaded.disabledApps, []);
});

test('disabledApps conserva solo cadenas y no repite ids', () => {
  assert.deepEqual(DEFAULT_SETTINGS.disabledApps, []);
  assert.deepEqual(parseSettings(null).disabledApps, []);
  const settings = parseSettings(
    JSON.stringify({ disabledApps: ['memento', 'codice', 'memento', 3, null, 'memento'] }),
  );
  assert.deepEqual(settings.disabledApps, ['memento', 'codice']);
  assert.deepEqual(parseSettings(JSON.stringify({ disabledApps: 'memento' })).disabledApps, []);
});

test('los ajustes válidos se conservan y se completan con los valores por defecto', () => {
  const settings = parseSettings(JSON.stringify({ activeApp: 'codice', startWithWindows: false }));
  assert.equal(settings.activeApp, 'codice');
  assert.equal(settings.startWithWindows, false);
  assert.deepEqual(settings.window, DEFAULT_SETTINGS.window);
  assert.deepEqual(settings.lastThemeByApp, {});
});

test('el modo de color es oscuro por defecto y solo acepta «light» explícito', () => {
  assert.equal(DEFAULT_SETTINGS.colorScheme, 'dark');
  assert.equal(parseSettings(null).colorScheme, 'dark');
  assert.equal(parseSettings(JSON.stringify({ colorScheme: 'light' })).colorScheme, 'light');
  assert.equal(parseSettings(JSON.stringify({ colorScheme: 'dark' })).colorScheme, 'dark');
  assert.equal(parseSettings(JSON.stringify({ colorScheme: 'LIGHT' })).colorScheme, 'dark');
  assert.equal(parseSettings(JSON.stringify({ colorScheme: 'auto' })).colorScheme, 'dark');
});

test('el plazo de cierre de la independiente tiene valor por defecto y se respeta', () => {
  assert.equal(DEFAULT_SETTINGS.independentCloseTimeoutMs, 10000);
  assert.equal(parseSettings(JSON.stringify({ independentCloseTimeoutMs: 5000 })).independentCloseTimeoutMs, 5000);
  assert.equal(parseSettings(JSON.stringify({ independentCloseTimeoutMs: -1 })).independentCloseTimeoutMs, 10000);
  assert.equal(parseSettings(JSON.stringify({ independentCloseTimeoutMs: 'mucho' })).independentCloseTimeoutMs, 10000);
});

test('globalShortcuts conserva solo las entradas con valor cadena', () => {
  assert.deepEqual(DEFAULT_SETTINGS.globalShortcuts, {});
  assert.deepEqual(parseSettings(null).globalShortcuts, {});
  const settings = parseSettings(
    JSON.stringify({
      globalShortcuts: {
        gmail: 'Ctrl+Alt+Shift+1',
        memento: '',
        codice: 3,
        todo: null,
      },
    }),
  );
  assert.deepEqual(settings.globalShortcuts, { gmail: 'Ctrl+Alt+Shift+1', memento: '' });
  assert.deepEqual(parseSettings(JSON.stringify({ globalShortcuts: 'nada' })).globalShortcuts, {});
});

test('ida y vuelta de serialización', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    activeApp: 'memento',
    lastTheme: { mode: 'light' as const, vars: { '--bg-primary': '#ffffff' } },
  };
  assert.deepEqual(parseSettings(serializeSettings(settings)), settings);
});

test('el almacén carga por defecto si no hay fichero y guarda y relee', async (t) => {
  const file = await tempFile(t);
  const store = createSettingsStore(file);
  assert.deepEqual(await store.load(), DEFAULT_SETTINGS);

  const updated = { ...DEFAULT_SETTINGS, activeApp: 'codice' };
  await store.save(updated);
  assert.deepEqual(await store.load(), updated);
});

test('el almacén avisa de un fichero corrupto y usa los valores por defecto con bienvenida dada', async (t) => {
  const file = await tempFile(t);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, '{ roto', 'utf8');
  const messages: string[] = [];
  const store = createSettingsStore(file, (message) => messages.push(message));
  const loaded = await store.load();
  assert.equal(loaded.onboarded, true);
  assert.deepEqual({ ...loaded, onboarded: false }, DEFAULT_SETTINGS);
  assert.equal(messages.length, 1);
});

test('flush escribe el guardado programado con antirrebote', async (t) => {
  const file = await tempFile(t);
  const store = createSettingsStore(file);
  const updated = { ...DEFAULT_SETTINGS, activeApp: 'memento' };
  store.scheduleSave(updated);
  await store.flush();
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), updated);
});

test('language: solo es y en; lo demás sigue al sistema, también sin fichero legible', () => {
  assert.equal(parseSettings(null).language, 'system');
  assert.equal(parseSettings(JSON.stringify({ language: 'en' })).language, 'en');
  assert.equal(parseSettings(JSON.stringify({ language: 'es' })).language, 'es');
  assert.equal(parseSettings(JSON.stringify({ language: 'fr' })).language, 'system');
  assert.equal(readLanguageChoice('Z:/no-existe/settings.json'), 'system');
});
