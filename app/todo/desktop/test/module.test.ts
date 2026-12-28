// Criterio de aceptación 10: conformidad con el contrato de suite, con runtime doble y sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { AppLockedError } from '../src/app-lock.ts';
import { createTodoModule, createTodoModuleWith } from '../src/module.ts';
import { INVOKE_CHANNELS } from '../src/ipc.ts';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';
import { WATCH_DEBOUNCE_MS, writeTasks } from '../src/host/tasks-file.ts';
import type { IpcMainLike } from '../src/module-ipc.ts';
import type { ModuleRuntime } from '../src/module-electron.ts';
import type { AppContext, AppStatus } from '../src/suite-contract.ts';

async function writeSettings(dataDir: string, folder: string | null): Promise<void> {
  const store = new SettingsStore(join(dataDir, 'settings.json'));
  await store.save({ folder, settings: defaultSettings(), window: DEFAULT_WINDOW });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition() && Date.now() - start < timeoutMs) await sleep(50);
}

/** Silencia `console.error` durante la prueba (los caminos de error avisan a propósito). */
function silenceConsoleError(t: TestContext): void {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
}

async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'todo-module-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;
type IpcEventListener = (event: { sender: unknown }, ...args: unknown[]) => void;

interface FakeIpcMain {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
  listeners: Map<string, IpcEventListener[]>;
}

/** `ipcMain` falso que imita a Electron: rechaza registrar dos veces el mismo canal. */
function makeIpcMain(): FakeIpcMain {
  const handlers = new Map<string, IpcListener>();
  const listeners = new Map<string, IpcEventListener[]>();
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, listener);
    },
    on: (channel, listener) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener);
      listeners.set(channel, list);
    },
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
    removeListener: (channel, listener) => {
      const list = listeners.get(channel);
      if (list !== undefined) listeners.set(channel, list.filter((item) => item !== listener));
    },
  };
  return { ipcMain, handlers, listeners };
}

function makeRuntime(ipcMain: IpcMainLike): ModuleRuntime {
  return {
    ipcMain,
    appVersion: '0.1.0',
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
}

/** `AppContext` de mentira; `webContents` devuelve un remitente que anota los envíos. */
function makeContext(
  dataDir: string,
  sent: unknown[][] = [],
  hooks: {
    showApp?: () => void;
    setLoginItem?: (open: boolean) => void;
    setStatus?: (status: AppStatus) => void;
  } = {},
): AppContext {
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
    showApp: hooks.showApp ?? (() => {}),
    setStatus: hooks.setStatus ?? (() => {}),
    setLoginItem: hooks.setLoginItem ?? (() => {}),
  };
}

test('id, esquemas y acciones de bandeja del contrato', () => {
  const module = createTodoModule();
  assert.equal(module.id, 'todo');
  assert.deepEqual(module.schemes, []);
  assert.deepEqual(module.trayEntries, [{ id: 'new-task', label: 'Nueva tarea' }]);
});

test('command desconocido avisa por consola', (t) => {
  const original = console.warn;
  const avisos: unknown[] = [];
  console.warn = (...args: unknown[]) => {
    avisos.push(args[0]);
  };
  t.after(() => {
    console.warn = original;
  });

  createTodoModule().command('desconocido');

  assert.equal(avisos.length, 1);
  assert.match(String(avisos[0]), /desconocido/);
});

test('command("new-task") trae la app al frente y envía el comando', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain } = makeIpcMain();
  const sent: unknown[][] = [];
  let shown = 0;
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });

  await module.start(makeContext(dir, sent, { showApp: () => { shown += 1; } }));
  module.command('new-task');

  assert.equal(shown, 1);
  assert.deepEqual(sent, [['todo:command', 'new-task']]);
});

test('start toma el bloqueo primero y registra todos los canales con prefijo todo:', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain, handlers } = makeIpcMain();
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });

  await module.start(makeContext(dir));

  assert.ok(existsSync(join(dir, 'app.lock')), 'start debería haber tomado el bloqueo');
  assert.equal(handlers.size, INVOKE_CHANNELS.length);
  for (const channel of handlers.keys()) {
    assert.ok(channel.startsWith('todo:'), `el canal «${channel}» no empieza por todo:`);
  }
});

test('stop es idempotente y suelta el bloqueo', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain, handlers } = makeIpcMain();
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));

  await module.start(makeContext(dir));
  await module.stop();
  await module.stop();

  assert.equal(handlers.size, 0, 'stop debería soltar los handlers');
  assert.equal(existsSync(join(dir, 'app.lock')), false, 'stop debería soltar el bloqueo');

  await module.start(makeContext(dir));
  assert.ok(handlers.has('todo:getState'));
  await module.stop();
});

test('start con el bloqueo ocupado no carga el runtime ni registra canales', async (t) => {
  const dir = await tempDataDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: process.pid, holder: 'Sisifo', startedAt: 1 }));

  const { ipcMain, handlers } = makeIpcMain();
  let runtimeCargado = false;
  const module = createTodoModuleWith(async () => {
    runtimeCargado = true;
    return makeRuntime(ipcMain);
  });

  await assert.rejects(module.start(makeContext(dir)), (error: unknown) => {
    assert.ok(error instanceof AppLockedError);
    assert.equal(error.pid, process.pid);
    return true;
  });
  assert.equal(runtimeCargado, false);
  assert.equal(handlers.size, 0);
});

test('setStatus pasa a error al fallar un guardado y vuelve a none al recuperarse', async (t) => {
  const dir = await tempDataDir(t);
  const bogus = join(dir, 'no-es-carpeta');
  await writeFile(bogus, 'soy un fichero', 'utf8');
  await writeSettings(dir, bogus);
  silenceConsoleError(t);

  const { ipcMain, handlers } = makeIpcMain();
  const statuses: AppStatus[] = [];
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });

  const context = makeContext(dir, [], { setStatus: (status) => statuses.push(status) });
  await module.start(context);
  assert.deepEqual(statuses.at(-1), { badge: 'none', detail: '' });

  const sender = context.webContents();
  const saveTasks = handlers.get('todo:saveTasks');
  assert.ok(saveTasks !== undefined);

  await saveTasks({ sender }, '# Tareas\n');
  assert.deepEqual(statuses.at(-1), { badge: 'error', detail: 'No se pudo guardar tareas.md' });

  await rm(bogus, { force: true });
  await mkdir(bogus, { recursive: true });
  await saveTasks({ sender }, '# Tareas\n');
  assert.deepEqual(statuses.at(-1), { badge: 'none', detail: '' });

  await module.stop();
});

test('reenvía los cambios externos del fichero como todo:fileChanged', async (t) => {
  const dir = await tempDataDir(t);
  const folder = join(dir, 'tareas');
  await mkdir(folder, { recursive: true });
  await writeSettings(dir, folder);
  silenceConsoleError(t);

  const sent: unknown[][] = [];
  const { ipcMain } = makeIpcMain();
  const module = createTodoModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });

  await module.start(makeContext(dir, sent));
  await writeTasks(folder, '# Tareas\n\n- [ ] externa\n');
  await waitFor(() => sent.some(([channel]) => channel === 'todo:fileChanged'));

  assert.deepEqual(
    sent.find(([channel]) => channel === 'todo:fileChanged'),
    ['todo:fileChanged', '# Tareas\n\n- [ ] externa\n'],
  );

  await module.stop();
  await sleep(WATCH_DEBOUNCE_MS + 50);
});

test('workFolders: la carpeta de tareas elegida; nada en el primer arranque', async (t) => {
  const dataDir = await tempDataDir(t);
  const module = createTodoModule();
  assert.deepEqual(await module.workFolders(dataDir), []);
  await writeSettings(dataDir, 'Z:\\tareas');
  assert.deepEqual(await module.workFolders(dataDir), ['Z:\\tareas']);
});
