// Criterio de aceptación 1: `settings.json` v2, normalización que nunca lanza y escritura atómica.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { DEFAULT_WINDOW, SETTINGS_VERSION, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';

async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'todo-settings-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

/** Recoge y silencia `console.error` durante la prueba. */
function captureConsoleError(t: TestContext): unknown[] {
  const original = console.error;
  const calls: unknown[] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args[0]);
  };
  t.after(() => {
    console.error = original;
  });
  return calls;
}

describe('SettingsStore', () => {
  it('sin fichero devuelve los valores por defecto del contrato', async (t) => {
    const dir = await tempDir(t);
    const data = await new SettingsStore(join(dir, 'settings.json')).load();
    assert.deepEqual(data.settings, defaultSettings());
    assert.equal(data.folder, null);
    assert.deepEqual(data.window, DEFAULT_WINDOW);
  });

  it('un JSON roto avisa por consola y devuelve los valores por defecto sin lanzar', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, '{ esto no es json', 'utf8');
    const errores = captureConsoleError(t);
    const data = await new SettingsStore(file).load();
    assert.deepEqual(data.settings, defaultSettings());
    assert.equal(data.folder, null);
    assert.equal(errores.length, 1);
    assert.match(String(errores[0]), /no es JSON válido/);
  });

  it('un error de lectura que no es ENOENT (EACCES/EISDIR) devuelve defaults y avisa', async (t) => {
    const dir = await tempDir(t);
    // Un directorio en el lugar del fichero fuerza un error de lectura que no es ENOENT.
    const file = join(dir, 'settings.json');
    await mkdir(file, { recursive: true });
    const errores = captureConsoleError(t);
    const data = await new SettingsStore(file).load();
    assert.deepEqual(data.settings, defaultSettings());
    assert.equal(data.folder, null);
    assert.deepEqual(data.window, DEFAULT_WINDOW);
    assert.equal(errores.length, 1);
    assert.match(String(errores[0]), /No se pudo leer/);
  });

  it('ignora las claves de la v1 (`account` y `lists`) y deja `folder` a null', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({
      version: 1,
      account: { serverUrl: 'https://cal.example/', username: 'ana' },
      lists: [{ id: 'a', kind: 'caldav', url: 'https://cal.example/a/' }],
      settings: { colorMode: 'light', syncIntervalMinutes: 10 },
      window: { width: 900, height: 600, x: 1, y: 2, maximized: true },
    }), 'utf8');
    const data = await new SettingsStore(file).load();
    assert.equal(data.folder, null);
    assert.deepEqual(data.settings, defaultSettings());
    assert.deepEqual(data.window, { width: 900, height: 600, x: 1, y: 2, maximized: true });
  });

  it('normaliza campos basura campo a campo', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({
      version: 2,
      folder: 42,
      colorMode: 'rosa',
      startWithWindows: 'sí',
      window: { width: 10, height: 'alto' },
    }), 'utf8');
    const data = await new SettingsStore(file).load();
    assert.equal(data.folder, null);
    assert.equal('colorMode' in data.settings, false);
    assert.equal(data.settings.startWithWindows, true);
    assert.equal(data.window.width, 480);
    assert.equal(data.window.height, DEFAULT_WINDOW.height);
  });

  it('save + load conserva carpeta, ajustes y ventana', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    const data = await store.load();
    data.folder = 'C:\\tareas';
    data.settings = { startWithWindows: false };
    data.window = { width: 1000, height: 700, x: 10, y: 20, maximized: true };
    await store.save(data);

    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.equal(raw['version'], SETTINGS_VERSION);
    assert.equal(raw['folder'], 'C:\\tareas');
    assert.equal(raw['colorMode'], undefined);
    assert.equal(raw['startWithWindows'], false);

    const reloaded = await store.load();
    assert.deepEqual(reloaded, data);
  });

  it('escribe de forma atómica: no deja ficheros temporales', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    await store.save(await store.load());
    await store.save(await store.load());
    assert.deepEqual(await readdir(dir), ['settings.json']);
  });
});
