// Criterios de aceptación 6–8: elección de carpeta, carpeta desaparecida, avisos de cambio
// externo (sin rebote del guardado propio) y transición de la insignia al fallar el guardado.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { TodoHost } from '../src/host/host.ts';
import type { HostEnv } from '../src/host/host.ts';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';
import { TASKS_FILE, WATCH_DEBOUNCE_MS, writeTasks } from '../src/host/tasks-file.ts';

async function tempDir(t: TestContext, prefix = 'todo-host-'): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition() && Date.now() - start < timeoutMs) await sleep(50);
}

function makeEnv(dataDir: string, overrides: Partial<HostEnv> = {}): HostEnv {
  return {
    dataDir,
    embedded: false,
    appVersion: '0.1.0',
    setLoginItem: () => {},
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    ...overrides,
  };
}

async function writeSettings(dataDir: string, folder: string | null): Promise<void> {
  const store = new SettingsStore(join(dataDir, 'settings.json'));
  await store.save({ folder, settings: defaultSettings(), window: DEFAULT_WINDOW });
}

/** Silencia `console.error` durante la prueba (los caminos de error avisan a propósito). */
function silenceConsoleError(t: TestContext): void {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
}

describe('TodoHost.pickFolder', () => {
  it('cancelado devuelve null y deja los ajustes intactos', async (t) => {
    const dataDir = await tempDir(t);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });

    assert.equal(await host.pickFolder(null), null);
    assert.deepEqual(await new SettingsStore(join(dataDir, 'settings.json')).load(), {
      folder: null,
      settings: defaultSettings(),
      window: DEFAULT_WINDOW,
    });
  });

  it('elegido guarda la carpeta y lee (crea) tareas.md', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    const host = await TodoHost.create(makeEnv(dataDir, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [folder] }),
    }));
    t.after(async () => {
      await host.stop();
    });

    const state = await host.pickFolder(null);
    assert.equal(state?.folder, folder);
    assert.equal(state?.markdown, '# Tareas\n');

    const saved = await new SettingsStore(join(dataDir, 'settings.json')).load();
    assert.equal(saved.folder, folder);
  });

  it('con tareas.md ilegible devuelve estado con error, sin rechazar', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await mkdir(join(folder, TASKS_FILE), { recursive: true });
    silenceConsoleError(t);
    const host = await TodoHost.create(makeEnv(dataDir, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [folder] }),
    }));
    t.after(async () => {
      await host.stop();
    });

    const state = await host.pickFolder(null);
    assert.ok(state !== null);
    assert.match(state.folderError ?? '', /No se puede usar/);
    assert.equal(state.markdown, null);
  });
});

describe('TodoHost.getState', () => {
  it('carpeta guardada desaparecida → folderError con el texto exacto', async (t) => {
    const dataDir = await tempDir(t);
    const folder = join(dataDir, 'desaparecida');
    await writeSettings(dataDir, folder);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });

    const state = await host.getState();
    assert.equal(
      state.folderError,
      `La carpeta «${folder}» no existe o no está disponible. Comprueba que está conectada o elige otra.`,
    );
    assert.equal(state.markdown, null);
  });

  it('carpeta utilizable pero tareas.md ilegible → folderError con la causa, sin rechazar', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await mkdir(join(folder, TASKS_FILE), { recursive: true });
    await writeSettings(dataDir, folder);
    silenceConsoleError(t);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });

    const state = await host.getState();
    assert.match(state.folderError ?? '', /No se puede usar/);
    assert.match(state.folderError ?? '', /Elige una carpeta en la que puedas escribir/);
    assert.equal(state.markdown, null);
  });
});

describe('TodoHost y la vigilancia', () => {
  it('un guardado propio no emite un cambio externo; uno externo sí', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    const host = await TodoHost.create(makeEnv(dataDir, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [folder] }),
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.pickFolder(null);
    const changes: string[] = [];
    host.onFileChanged((markdown) => changes.push(markdown));

    await host.saveTasks('# Tareas\n\n- [ ] propia\n');
    await sleep(WATCH_DEBOUNCE_MS + 150);
    assert.deepEqual(changes, []);

    await writeTasks(folder, '# Tareas\n\n- [ ] externa\n');
    await waitFor(() => changes.length > 0);
    assert.deepEqual(changes, ['# Tareas\n\n- [ ] externa\n']);
  });
});

describe('TodoHost.updateSettings', () => {
  it('mezcla, persiste y aplica startWithWindows con setLoginItem', async (t) => {
    const dataDir = await tempDir(t);
    const llamadas: boolean[] = [];
    const host = await TodoHost.create(makeEnv(dataDir, {
      setLoginItem: (open) => llamadas.push(open),
    }));
    t.after(async () => {
      await host.stop();
    });

    const next = await host.updateSettings({ startWithWindows: false });
    assert.deepEqual(next, { startWithWindows: false });
    assert.deepEqual(llamadas, [false]);

    await host.updateSettings({ startWithWindows: false });
    assert.deepEqual(llamadas, [false], 'sin cambio no vuelve a llamar a setLoginItem');

    const saved = await new SettingsStore(join(dataDir, 'settings.json')).load();
    assert.deepEqual(saved.settings, { startWithWindows: false });
  });
});

describe('TodoHost.saveTasks', () => {
  it('al fallar rechaza con el mensaje y marca insignia error; al recuperarse vuelve a none', async (t) => {
    const dataDir = await tempDir(t);
    const bogus = join(dataDir, 'no-es-carpeta');
    await writeFile(bogus, 'soy un fichero', 'utf8');
    await writeSettings(dataDir, bogus);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    const states: boolean[] = [];
    host.onSaveState((failed) => states.push(failed));

    await assert.rejects(host.saveTasks('# Tareas\n'), /No se pudo guardar/);
    assert.deepEqual(states, [true]);

    await rm(bogus, { force: true });
    await mkdir(bogus, { recursive: true });
    await host.saveTasks('# Tareas\n');
    assert.deepEqual(states, [true, false]);
  });
});
