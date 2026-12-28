// Pruebas de los métodos de suite en To-do: search, openResult, seedDemo y relocateFolders,
// sin Electron y sobre una carpeta temporal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { ROCK_DAYS, localDate, parseLists, stoneFor } from '@todo/core';
import { createTodoModule, createTodoModuleWith } from '../src/module.ts';
import type { IpcMainLike } from '../src/module-ipc.ts';
import type { ModuleRuntime } from '../src/module-electron.ts';
import { AGES_FILE } from '../src/host/ages-store.ts';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';
import { TASKS_FILE, writeTasks } from '../src/host/tasks-file.ts';
import type { AppContext } from '../src/suite-contract.ts';
import { setLanguage } from '../../../suite-ui/src/i18n/index.ts';

async function tempDataDir(t: TestContext, prefix = 'todo-suite-'): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;

interface FakeIpcMain {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
}

function makeIpcMain(): FakeIpcMain {
  const handlers = new Map<string, IpcListener>();
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, listener);
    },
    on: () => {},
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
    removeListener: () => {},
  };
  return { ipcMain, handlers };
}

function makeRuntime(ipcMain: IpcMainLike): ModuleRuntime {
  return {
    ipcMain,
    appVersion: '0.1.0',
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
}

function makeContext(dataDir: string, sent: unknown[][] = []): AppContext {
  const sender = {
    send: (...args: unknown[]) => {
      sent.push(args);
    },
  } as unknown as NonNullable<ReturnType<AppContext['webContents']>>;
  return {
    dataDir,
    assetsDir: dataDir,
    embedded: false,
    session: {} as AppContext['session'],
    webContents: () => sender,
    window: () => null,
    windowAction: () => {},
    showApp: () => {},
    setStatus: () => {},
    setLoginItem: () => {},
  };
}

async function writeSettings(dataDir: string, folder: string): Promise<void> {
  await new SettingsStore(join(dataDir, 'settings.json')).save({
    folder,
    settings: defaultSettings(),
    window: DEFAULT_WINDOW,
  });
}

test('search busca en pendientes y hechas sin tildes ni mayúsculas, con detalle y límite', async (t) => {
  const dataDir = await tempDataDir(t);
  const folder = await tempDataDir(t, 'todo-carpeta-');
  await writeSettings(dataDir, folder);
  await writeTasks(
    folder,
    '# Tareas\n\n## Casa\n\n- [ ] Reunión con Ana\n- [ ] Comprar pan\n- [x] Revisar correo\n\n## Trabajo\n\n- [ ] preparar reunion\n',
  );
  const { ipcMain } = makeIpcMain();
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });
  await module.start(makeContext(dataDir));

  const found = await module.search!('reunion', 8);
  assert.deepEqual(
    found.map((result) => [result.title, result.detail]),
    [
      ['Reunión con Ana', 'Casa'],
      ['preparar reunion', 'Trabajo'],
    ],
  );
  assert.equal((await module.search!('reunion', 1)).length, 1);
  assert.deepEqual(await module.search!('', 8), []);
  assert.deepEqual(await module.search!('reunion', 0), []);
  assert.deepEqual(await module.search!('reunion', Number.NaN), []);

  // También encuentra tareas hechas.
  const done = await module.search!('revisar', 8);
  assert.deepEqual(done.map((result) => result.title), ['Revisar correo']);
});

test('openResult envía la tarea objetivo y un id desconocido no lanza', async (t) => {
  const dataDir = await tempDataDir(t);
  const folder = await tempDataDir(t, 'todo-carpeta-');
  await writeSettings(dataDir, folder);
  await writeTasks(folder, '# Tareas\n\n## Casa\n\n- [ ] Reunión\n');
  const sent: unknown[][] = [];
  const { ipcMain } = makeIpcMain();
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });
  await module.start(makeContext(dataDir, sent));

  const found = await module.search!('reunion', 8);
  assert.equal(found.length, 1);
  await module.openResult!(found[0]!.id);
  assert.deepEqual(sent.at(-1), [
    'todo:openResult',
    { listTitle: 'Casa', text: 'Reunión', done: false },
  ]);

  // La tarea ya no está: openResult no falla (el renderer avisa).
  await writeTasks(folder, '# Tareas\n\n## Casa\n\n');
  await module.openResult!(found[0]!.id);

  const originalWarn = console.warn;
  console.warn = () => {};
  t.after(() => {
    console.warn = originalWarn;
  });
  await module.openResult!('no es json');
});

test('seedDemo crea tres listas con urgente, hechas y una tarea con roca, determinista e idioma', async (t) => {
  const now = Date.UTC(2026, 3, 15, 10, 0, 0);
  const dirA = await tempDataDir(t);
  const dirB = await tempDataDir(t);
  const dirEn = await tempDataDir(t);
  const module = createTodoModule();
  assert.ok(module.seedDemo !== undefined);
  assert.ok(module.relocateFolders !== undefined);

  await module.seedDemo!(dirA, now);
  await module.seedDemo!(dirB, now + 3_600_000);

  const dataA = await new SettingsStore(join(dirA, 'settings.json')).load();
  assert.ok(dataA.folder !== null && dataA.folder.startsWith(dirA));
  assert.equal(dataA.settings.startWithWindows, false);
  const markdownA = await readFile(join(dataA.folder!, TASKS_FILE), 'utf8');
  const markdownB = await readFile(join(dataA.folder!.replace(dirA, dirB), TASKS_FILE), 'utf8');
  assert.equal(markdownA, markdownB);
  const lists = parseLists(markdownA, () => '');
  assert.equal(lists.length, 3);
  assert.ok(lists.some((list) => list.tasks.some((task) => task.urgent && !task.done)));
  assert.ok(lists.some((list) => list.tasks.some((task) => task.done)));
  const rockTask = lists.flatMap((list) => list.tasks).find((task) => task.text === 'Revisar el plan del trimestre');
  assert.ok(rockTask !== undefined && !rockTask.done);

  const agesA = await readFile(join(dirA, AGES_FILE), 'utf8');
  const agesB = await readFile(join(dirB, AGES_FILE), 'utf8');
  const parsedAges = JSON.parse(agesA) as { version: number; folder: string; since: Record<string, string> };
  const parsedAgesB = JSON.parse(agesB) as { version: number; folder: string; since: Record<string, string> };
  assert.equal(parsedAges.version, 1);
  assert.equal(parsedAges.folder, dataA.folder);
  assert.equal(parsedAgesB.folder, join(dirB, 'tareas'));
  assert.deepEqual(parsedAges.since, parsedAgesB.since);
  assert.equal(parsedAges.since['Revisar el plan del trimestre'], localDate(new Date(now - ROCK_DAYS * 86_400_000)));
  assert.equal(stoneFor(parsedAges.since['Revisar el plan del trimestre']!, localDate(new Date(now))), 'rock');

  setLanguage('en');
  try {
    await module.seedDemo!(dirEn, now);
  } finally {
    setLanguage('es');
  }
  const dataEn = await new SettingsStore(join(dirEn, 'settings.json')).load();
  const markdownEn = await readFile(join(dataEn.folder!, TASKS_FILE), 'utf8');
  assert.match(markdownEn, /Buy bread/);
  assert.match(markdownEn, /Prepare the meeting/);
});

test('relocateFolders cambia la carpeta de las tareas y la de ages.json si se movió', async (t) => {
  const dataDir = await tempDataDir(t);
  const oldFolder = join(dataDir, 'viejo', 'tareas');
  const newFolder = join(dataDir, 'nuevo', 'tareas');
  await writeSettings(dataDir, oldFolder);
  await writeFile(
    join(dataDir, AGES_FILE),
    JSON.stringify({ version: 1, folder: oldFolder, since: { A: '2026-01-02' } }),
    'utf8',
  );
  const module = createTodoModule();

  await module.relocateFolders!(dataDir, [{ from: join(dataDir, 'viejo'), to: join(dataDir, 'nuevo') }]);

  const data = await new SettingsStore(join(dataDir, 'settings.json')).load();
  assert.equal(data.folder, newFolder);
  const ages = JSON.parse(await readFile(join(dataDir, AGES_FILE), 'utf8')) as { folder: string; since: Record<string, string> };
  assert.equal(ages.folder, newFolder);
  assert.deepEqual(ages.since, { A: '2026-01-02' });

  await module.relocateFolders!(dataDir, [{ from: 'Z:\\otra', to: 'Z:\\nueva' }]);
  const unchanged = await new SettingsStore(join(dataDir, 'settings.json')).load();
  assert.equal(unchanged.folder, newFolder);
});

test('la copia incluye la carpeta de tareas y se niega con ajustes ilegibles', async (t) => {
  const dataDir = await tempDataDir(t);
  await writeSettings(dataDir, join(dataDir, 'tareas'));
  const module = createTodoModule();
  assert.deepEqual(await module.backupFolders!(dataDir), [join(dataDir, 'tareas')]);
  await writeFile(join(dataDir, 'settings.json'), '{roto', 'utf8');
  await assert.rejects(module.backupFolders!(dataDir), /la copia no se ha hecho/);
});
