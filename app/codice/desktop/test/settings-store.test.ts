import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DeviceSettings } from '../../app/src/platform.ts';
import { SettingsStore, storeFor } from '../src/host/settings-store.ts';

async function tempSettings(t: TestContext): Promise<{ store: SettingsStore; file: string }> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-settings-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  const file = join(folder, 'settings.json');
  return { store: new SettingsStore(file), file };
}

const SAMPLE: DeviceSettings = {
  deviceName: 'EQUIPO',
  serverUrl: 'https://codice.ejemplo.ts.net',
  colorMode: 'light',
  defaultView: 'read',
  zoom: 120,
  readableLineLength: false,
  spellcheck: false,
  reopenLastVault: false,
  recentVaults: [
    { localId: 'a', name: 'Cuaderno', folder: 'C:/notas/Cuaderno', remoteVaultId: 'Cuaderno' },
    { localId: 'b', name: 'Local', folder: null, remoteVaultId: null },
  ],
};

describe('SettingsStore', () => {
  it('sin fichero devuelve los valores por defecto y el nombre del equipo', async (t) => {
    const { store } = await tempSettings(t);
    const settings = await store.load();
    assert.equal(settings.deviceName, hostname());
    assert.equal(settings.serverUrl, '');
    assert.equal(settings.colorMode, 'system');
    assert.equal(settings.defaultView, 'edit');
    assert.equal(settings.zoom, 100);
    assert.equal(settings.readableLineLength, true);
    assert.equal(settings.spellcheck, true);
    assert.equal(settings.reopenLastVault, true);
    assert.deepEqual(settings.recentVaults, []);
  });

  it('save + load ignora el colorMode guardado y devuelve system', async (t) => {
    const { store } = await tempSettings(t);
    await store.save(SAMPLE);
    assert.deepEqual(await store.load(), { ...SAMPLE, colorMode: 'system' });
  });

  it('un JSON inválido devuelve los valores por defecto sin lanzar', async (t) => {
    const { store, file } = await tempSettings(t);
    await writeFile(file, '{ esto no es json', 'utf8');
    const settings = await store.load();
    assert.equal(settings.deviceName, hostname());
    assert.equal(settings.zoom, 100);
  });

  it('conserva campos ajenos (window) al guardar', async (t) => {
    const { store, file } = await tempSettings(t);
    const window = { width: 1200, height: 800, x: 10, y: 20, maximized: false };
    await writeFile(file, JSON.stringify({ ...SAMPLE, window }), 'utf8');
    await store.save(SAMPLE);
    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(raw.window, window);
  });

  it('saveWindow guarda la ventana sin tocar los ajustes', async (t) => {
    const { store, file } = await tempSettings(t);
    await store.save(SAMPLE);
    const window = { width: 1280, height: 720, x: 1, y: 2, maximized: true };
    await store.saveWindow(window);

    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(raw.window, window);
    assert.deepEqual(await store.load(), { ...SAMPLE, colorMode: 'system' });
  });

  it('serializa escrituras simultáneas sin perder la última', async (t) => {
    const { store, file } = await tempSettings(t);
    const first: DeviceSettings = { ...SAMPLE, deviceName: 'PRIMERO' };
    const second: DeviceSettings = { ...SAMPLE, deviceName: 'SEGUNDO' };
    await Promise.all([store.save(first), store.save(second)]);

    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.equal(raw.deviceName, 'SEGUNDO');
  });

  it('storeFor devuelve la misma instancia por ruta', async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'codice-settings-'));
    t.after(async () => {
      await rm(folder, { recursive: true, force: true });
    });
    const file = join(folder, 'settings.json');
    assert.equal(storeFor(file), storeFor(file));
    assert.notEqual(storeFor(file), storeFor(join(folder, 'otro.json')));
  });
});
