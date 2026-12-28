// Ajustes: carga tolerante, cuentas explícitas, guardado agrupado y escritura atómica.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { SAVE_DEBOUNCE_MS, SettingsStore, defaultSettings } from '../src/settings.ts';

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'gmail-settings-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return dir;
}

describe('SettingsStore', () => {
  it('sin fichero carga por defecto con accounts null', async (t) => {
    const dir = await tempDir(t);
    const store = new SettingsStore(join(dir, 'settings.json'));
    assert.deepEqual(await store.load(), {
      zoomLevel: 0,
      contentTheme: 'sisifo',
      accounts: null,
      activeAccount: null,
    });
    assert.deepEqual(defaultSettings(), await store.load());
  });

  it('un JSON roto avisa y vuelve a los valores por defecto', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, '{roto', 'utf8');
    const original = console.warn;
    const avisos: string[] = [];
    console.warn = (...args: unknown[]) => avisos.push(args.map(String).join(' '));
    t.after(() => {
      console.warn = original;
    });

    const store = new SettingsStore(file);
    assert.deepEqual(await store.load(), {
      zoomLevel: 0,
      contentTheme: 'sisifo',
      accounts: null,
      activeAccount: null,
    });
    assert.ok(avisos.some((line) => line.includes(file)));
    assert.equal(await readFile(`${file}.corrupto`, 'utf8'), '{roto');
  });

  it('lo que es JSON pero no sirve se copia antes de usar los valores por defecto', async (t) => {
    t.mock.method(console, 'warn', () => {});
    for (const raw of ['null', '[]', '{"zoomLevel":1,"accounts":{"a":1}}']) {
      const file = join(await tempDir(t), 'settings.json');
      await writeFile(file, raw, 'utf8');
      const loaded = await new SettingsStore(file).load();
      assert.equal(loaded.accounts, null);
      assert.equal(loaded.zoomLevel, raw.startsWith('{') ? 1 : 0);
      assert.equal(await readFile(`${file}.corrupto`, 'utf8'), raw);
    }
  });

  it('un guardado agrupado que falló se reintenta en flush', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const file = join(await tempDir(t), 'settings.json');
    let failWrites = true;
    const store = new SettingsStore(file, {
      writeFile: async (path, content) => {
        if (failWrites) throw new Error('disco lleno');
        await writeFile(path, content, 'utf8');
      },
    });
    store.scheduleSave({ zoomLevel: 2, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    await new Promise((resolve) => setTimeout(resolve, SAVE_DEBOUNCE_MS + 100));
    failWrites = false;
    await store.flush();
    assert.equal((JSON.parse(await readFile(file, 'utf8')) as { zoomLevel: number }).zoomLevel, 2);
  });

  it('reintenta un fallo de lectura distinto de ENOENT y lo propaga si persiste', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const delays: number[] = [];
    let calls = 0;
    const recovered = new SettingsStore(file, {
      readRetries: 2,
      readRetryDelayMs: 7,
      delay: async (ms) => {
        delays.push(ms);
      },
      readFile: async () => {
        calls += 1;
        if (calls <= 2) throw Object.assign(new Error('bloqueado'), { code: 'EBUSY' });
        return JSON.stringify({ zoomLevel: 1, contentTheme: 'google', accounts: [], activeAccount: null });
      },
    });
    assert.deepEqual(await recovered.load(), {
      zoomLevel: 1,
      contentTheme: 'google',
      accounts: [],
      activeAccount: null,
    });
    assert.equal(calls, 3);
    assert.deepEqual(delays, [7, 7]);

    let failingCalls = 0;
    const failing = new SettingsStore(file, {
      readRetries: 1,
      delay: async () => {},
      readFile: async () => {
        failingCalls += 1;
        throw Object.assign(new Error('permiso denegado'), { code: 'EPERM' });
      },
    });
    await assert.rejects(failing.load(), /No se pudo leer.*permiso denegado/);
    assert.equal(failingCalls, 2);
  });

  it('flush rechaza si falla la escritura y un guardado agrupado no deja rechazos sin tratar', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    let failWrites = true;
    const store = new SettingsStore(file, {
      writeFile: async (path, content) => {
        if (failWrites) throw new Error('disco lleno');
        await writeFile(path, content, 'utf8');
      },
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    t.after(() => {
      process.off('unhandledRejection', onUnhandled);
    });

    store.scheduleSave({ zoomLevel: 1, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    await assert.rejects(store.flush(), /disco lleno/);

    store.scheduleSave({ zoomLevel: 2, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    await new Promise((resolve) => setTimeout(resolve, SAVE_DEBOUNCE_MS + 100));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);

    failWrites = false;
    store.scheduleSave({ zoomLevel: 3, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    await store.flush();
    assert.equal((JSON.parse(await readFile(file, 'utf8')) as { zoomLevel: number }).zoomLevel, 3);
  });

  it('guarda y una nueva carga devuelve el valor con las cuentas', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    const settings = {
      zoomLevel: 1.5,
      contentTheme: 'sisifo' as const,
      accounts: [{ id: 'gmail', provider: 'gmail' as const, label: '', partition: 'persist:gmail' }],
      activeAccount: 'gmail',
    };
    store.scheduleSave(settings);
    await store.flush();

    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), settings);
    assert.deepEqual(await new SettingsStore(file).load(), settings);
  });

  it('un solo guardado pendiente escribe el último valor', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    store.scheduleSave({ zoomLevel: 0.5, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    store.scheduleSave({ zoomLevel: 1, contentTheme: 'sisifo', accounts: null, activeAccount: null });
    await store.flush();
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
      zoomLevel: 1,
      contentTheme: 'sisifo',
      accounts: null,
      activeAccount: null,
    });
    assert.ok(SAVE_DEBOUNCE_MS > 0);
  });

  it('un fichero con solo zoomLevel usa el tema de Sísifo y accounts null', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({ zoomLevel: 0.5 }), 'utf8');
    assert.deepEqual(await new SettingsStore(file).load(), {
      zoomLevel: 0.5,
      contentTheme: 'sisifo',
      accounts: null,
      activeAccount: null,
    });
  });

  it('un contentTheme inválido no invalida el zoom ni las cuentas', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(
      file,
      JSON.stringify({
        zoomLevel: 1,
        contentTheme: 'x',
        accounts: [{ id: 'a', provider: 'proton', label: '', partition: 'persist:mail-a' }],
        activeAccount: 'a',
      }),
      'utf8',
    );
    assert.deepEqual(await new SettingsStore(file).load(), {
      zoomLevel: 1,
      contentTheme: 'sisifo',
      accounts: [{ id: 'a', provider: 'proton', label: '', partition: 'persist:mail-a' }],
      activeAccount: 'a',
    });
  });

  it('un zoom inválido no invalida las cuentas guardadas', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(
      file,
      JSON.stringify({
        zoomLevel: 'mucho',
        contentTheme: 'google',
        accounts: [{ id: 'a', provider: 'fastmail', label: 'Trabajo', partition: 'persist:mail-a' }],
        activeAccount: 'inexistente',
      }),
      'utf8',
    );
    assert.deepEqual(await new SettingsStore(file).load(), {
      zoomLevel: 0,
      contentTheme: 'google',
      accounts: [{ id: 'a', provider: 'fastmail', label: 'Trabajo', partition: 'persist:mail-a' }],
      activeAccount: 'a',
    });
  });

  it('accounts explícito vacío no se confunde con ausencia', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({ zoomLevel: 0, contentTheme: 'sisifo', accounts: [] }), 'utf8');
    assert.deepEqual(await new SettingsStore(file).load(), {
      zoomLevel: 0,
      contentTheme: 'sisifo',
      accounts: [],
      activeAccount: null,
    });
  });

  it('guardar google y recargar conserva el tema', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    store.scheduleSave({ zoomLevel: 0, contentTheme: 'google', accounts: null, activeAccount: null });
    await store.flush();
    assert.equal((await new SettingsStore(file).load()).contentTheme, 'google');
  });
});
