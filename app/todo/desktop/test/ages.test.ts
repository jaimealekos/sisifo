// Criterios 2–4 del contrato: fechas en `ages.json` del host, cambios externos,
// deshacer, cambio de carpeta y fichero dañado o no escribible.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { TodoHost } from '../src/host/host.ts';
import type { HostEnv } from '../src/host/host.ts';
import { AGES_FILE, AgesStore } from '../src/host/ages-store.ts';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';
import { TASKS_FILE, WATCH_DEBOUNCE_MS, writeTasks } from '../src/host/tasks-file.ts';

async function tempDir(t: TestContext, prefix = 'todo-rocks-'): Promise<string> {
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

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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

async function writeAges(dataDir: string, folder: string, since: Record<string, string>): Promise<void> {
  await writeFile(join(dataDir, AGES_FILE), JSON.stringify({ version: 1, folder, since }), 'utf8');
}

function silenceConsoleError(t: TestContext): void {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
}

describe('TodoHost y ages.json', () => {
  it('3. guarda tareas.md byte a byte y escribe las fechas aparte', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await writeSettings(dataDir, folder);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    const markdown = '# Tareas\n\n## Casa\n\n- [ ] ! Llamar\n- [x] Hecha\n';
    await host.saveTasks(markdown);
    assert.equal(await readFile(join(folder, TASKS_FILE), 'utf8'), markdown);
    assert.deepEqual(await host.getAges(), { Llamar: today() });
  });

  it('2. conserva fechas al mover de lista o marcar urgente, las reinicia al editar y las recupera al deshacer', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    const old = '2026-01-02';
    await writeSettings(dataDir, folder);
    await writeTasks(folder, '# Tareas\n\n- [ ] A\n- [ ] B\n');
    await writeAges(dataDir, folder, { A: old, B: old });
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    await host.getState();
    assert.deepEqual(await host.getAges(), { A: old, B: old });

    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] ! A\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { A: old, B: old });

    // Editar A: texto nuevo, fecha de hoy.
    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] ! A editada\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { 'A editada': today(), B: old });

    // Hecha y luego deshecha: recupera la fecha original.
    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] A editada\n- [x] B\n');
    assert.deepEqual(await host.getAges(), { 'A editada': today() });
    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] A editada\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { 'A editada': today(), B: old });

    // Borrada y luego restaurada: recupera la fecha original.
    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] A editada\n');
    assert.deepEqual(await host.getAges(), { 'A editada': today() });
    await host.saveTasks('# Tareas\n\n## Otra\n\n- [ ] A editada\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { 'A editada': today(), B: old });
  });

  it('ve cambios externos, los guarda en ages.json y avisa después', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await writeSettings(dataDir, folder);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    await host.getState();
    const avisos: string[] = [];
    host.onFileChanged((markdown) => {
      avisos.push(markdown);
    });
    await writeTasks(folder, '# Tareas\n\n- [ ] Externa\n');
    await waitFor(() => avisos.length > 0);
    assert.deepEqual(await host.getAges(), { Externa: today() });
    const raw = JSON.parse(await readFile(join(dataDir, AGES_FILE), 'utf8')) as Record<string, unknown>;
    assert.equal(raw['version'], 1);
    assert.equal(raw['folder'], folder);
    await sleep(WATCH_DEBOUNCE_MS + 50);
  });

  it('4. con ages.json dañado avisa, carga y guarda tareas', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await writeSettings(dataDir, folder);
    await writeTasks(folder, '# Tareas\n\n- [ ] A\n');
    await writeFile(join(dataDir, AGES_FILE), '{ esto no es json', 'utf8');
    silenceConsoleError(t);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    const state = await host.getState();
    assert.equal(state.markdown, '# Tareas\n\n- [ ] A\n');
    assert.deepEqual(await host.getAges(), { A: today() });
    await host.saveTasks('# Tareas\n\n- [ ] A\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { A: today(), B: today() });
  });

  it('4c. si ages.json no se pudo leer, esa sesión no lo escribe', async (t) => {
    const dataDir = await tempDir(t);
    const file = join(dataDir, AGES_FILE);
    await mkdir(file);
    silenceConsoleError(t);
    const store = new AgesStore(file);
    assert.equal(await store.load(), null);
    await rm(file, { recursive: true });
    await store.save('C:/tareas', { A: '2026-01-02' });
    await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' });
  });

  it('4b. con ages.json no escribible avisa, carga y saveTasks no falla', async (t) => {
    const dataDir = await tempDir(t);
    const folder = await tempDir(t, 'todo-carpeta-');
    await writeSettings(dataDir, folder);
    await writeTasks(folder, '# Tareas\n\n- [ ] A\n');
    await mkdir(join(dataDir, AGES_FILE), { recursive: true });
    silenceConsoleError(t);
    const host = await TodoHost.create(makeEnv(dataDir));
    t.after(async () => {
      await host.stop();
    });
    const state = await host.getState();
    assert.equal(state.markdown, '# Tareas\n\n- [ ] A\n');
    await host.saveTasks('# Tareas\n\n- [ ] A\n- [ ] B\n');
    assert.equal(await readFile(join(folder, TASKS_FILE), 'utf8'), '# Tareas\n\n- [ ] A\n- [ ] B\n');
    assert.deepEqual(await host.getAges(), { A: today(), B: today() });
  });

  it('al cambiar de carpeta no aplica las fechas de la anterior', async (t) => {
    const dataDir = await tempDir(t);
    const folder1 = await tempDir(t, 'todo-carpeta1-');
    const folder2 = await tempDir(t, 'todo-carpeta2-');
    await writeSettings(dataDir, folder1);
    await writeTasks(folder1, '# Tareas\n\n- [ ] A\n');
    await writeAges(dataDir, folder1, { A: '2026-01-02', Otra: '2026-01-02' });
    const host = await TodoHost.create(
      makeEnv(dataDir, {
        showOpenDialog: async () => ({ canceled: false, filePaths: [folder2] }),
      }),
    );
    t.after(async () => {
      await host.stop();
    });
    await host.getState();
    assert.deepEqual(await host.getAges(), { A: '2026-01-02' });

    await writeTasks(folder2, '# Tareas\n\n- [ ] A\n- [ ] Otra\n');
    await host.pickFolder(null);
    assert.deepEqual(await host.getAges(), { A: today(), Otra: today() });
    const raw = JSON.parse(await readFile(join(dataDir, AGES_FILE), 'utf8')) as Record<string, unknown>;
    assert.equal(raw['folder'], folder2);
  });
});
