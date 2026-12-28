import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { loadSettings, saveSettings, setStoragePersisted, storagePersisted } from '../src/settings.ts';
import type { DeviceSettings } from '@codice/app/platform';

/** Sustituye `globalThis.location` durante `run` y la restaura después. */
async function withOrigin<T>(origin: string, run: () => Promise<T>): Promise<T> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { value: { origin }, configurable: true });
  try {
    return await run();
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'location');
    else Object.defineProperty(globalThis, 'location', previous);
  }
}

/** Sustituye `globalThis.navigator` durante `run` y lo restaura después. */
async function withNavigator<T>(value: unknown, run: () => Promise<T>): Promise<T> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true });
  try {
    return await run();
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'navigator');
    else Object.defineProperty(globalThis, 'navigator', previous);
  }
}

function settings(over: Partial<DeviceSettings> = {}): DeviceSettings {
  return {
    deviceName: 'iPhone',
    serverUrl: 'https://codice.example',
    colorMode: 'dark',
    defaultView: 'edit',
    zoom: 100,
    readableLineLength: true,
    spellcheck: true,
    recentVaults: [],
    reopenLastVault: true,
    ...over,
  };
}

describe('settings', () => {
  it('sin datos guardados devuelve los valores por defecto', async () => {
    const idb = new IDBFactory();
    await withOrigin('https://codice.example', async () => {
      const loaded = await loadSettings(idb);
      assert.equal(loaded.serverUrl, 'https://codice.example');
      assert.equal(loaded.colorMode, 'dark');
      assert.equal(loaded.zoom, 100);
      assert.equal(loaded.defaultView, 'edit');
      assert.equal(loaded.readableLineLength, true);
      assert.equal(loaded.spellcheck, true);
      assert.deepEqual(loaded.recentVaults, []);
    });
  });

  it('save + load devuelve exactamente lo guardado', async () => {
    const idb = new IDBFactory();
    const saved = settings({
      deviceName: 'iPad',
      colorMode: 'light',
      defaultView: 'read',
      zoom: 130,
      readableLineLength: false,
      spellcheck: false,
      recentVaults: [{ localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: 'cuaderno' }],
    });
    await saveSettings(saved, idb);
    assert.deepEqual(await loadSettings(idb), saved);
  });

  it('un registro con campos inválidos se completa con los valores por defecto', async () => {
    const idb = new IDBFactory();
    // Un registro ajeno a DeviceSettings: se normaliza en vez de propagar basura.
    await saveSettings({ hola: true } as unknown as DeviceSettings, idb);
    const loaded = await loadSettings(idb);
    assert.equal(loaded.colorMode, 'dark');
    assert.equal(loaded.zoom, 100);
    assert.equal(loaded.defaultView, 'edit');
  });

  it('nombre por defecto: iPad con userAgent de iPad o Mac táctil; iPhone en el resto', async () => {
    await withOrigin('https://codice.example', () =>
      withNavigator(
        { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15', maxTouchPoints: 5 },
        async () => {
          assert.equal((await loadSettings(new IDBFactory())).deviceName, 'iPad');
        },
      ),
    );
    await withOrigin('https://codice.example', () =>
      withNavigator(
        { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 5 },
        async () => {
          assert.equal((await loadSettings(new IDBFactory())).deviceName, 'iPad');
        },
      ),
    );
    await withOrigin('https://codice.example', () =>
      withNavigator(
        { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36', maxTouchPoints: 5 },
        async () => {
          assert.equal((await loadSettings(new IDBFactory())).deviceName, 'iPhone');
        },
      ),
    );
  });

  it('el zoom guardado se acota a 80–200 en pasos de 10', async () => {
    const cases: [number, number][] = [
      [55, 80],
      [260, 200],
      [137, 140],
      [100, 100],
    ];
    for (const [stored, expected] of cases) {
      const idb = new IDBFactory();
      await saveSettings(settings({ zoom: stored }), idb);
      assert.equal((await loadSettings(idb)).zoom, expected);
    }
  });

  it('storagePersisted refleja el último resultado anotado', () => {
    setStoragePersisted(false);
    assert.equal(storagePersisted(), false);
    setStoragePersisted(true);
    assert.equal(storagePersisted(), true);
  });
});
