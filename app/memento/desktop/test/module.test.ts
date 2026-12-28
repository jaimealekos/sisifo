// Pruebas del módulo de Memento: interfaz pública y casos límite, sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { systemTimeZone } from '@memento/core';
import type { AppSnapshot } from '@memento/core';
import { AppLockedError } from '../src/app-lock.ts';
import { createMementoModule, createMementoModuleWith, noticeText, statusFor } from '../src/module.ts';
import { registerMementoIpc } from '../src/module-ipc.ts';
import type { IpcMainLike, ModuleIpcApi } from '../src/module-ipc.ts';
import type { ModuleRuntime } from '../src/module-electron.ts';
import type { AppContext, AppStatus } from '../src/suite-contract.ts';
import { fakeCrypto, flush } from './support.ts';

async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'memento-module-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

/** `AppContext` de mentira; solo `dataDir` y `embedded` importan para `start`. */
function makeContext(dataDir: string, embedded = false): AppContext {
  return {
    dataDir,
    assetsDir: dataDir,
    embedded,
    session: {} as AppContext['session'],
    webContents: () => null,
    window: () => null,
    windowAction: () => {},
    showApp: () => {},
    setStatus: () => {},
    setLoginItem: () => {},
  };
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

interface FakeRuntime {
  runtime: ModuleRuntime;
  themeListeners: Set<() => void>;
}

/** `ModuleRuntime` de mentira: sin Electron, con contadores para comprobar la limpieza. */
function makeRuntime(ipcMain: IpcMainLike, overrides: Partial<ModuleRuntime> = {}): FakeRuntime {
  const themeListeners = new Set<() => void>();
  const runtime: ModuleRuntime = {
    ipcMain,
    http: async () => ({ status: 200, headers: {}, body: '' }),
    crypto: fakeCrypto,
    notify: () => {},
    openExternal: async () => {},
    pickOpenIcs: async () => null,
    pickSaveIcs: async () => null,
    onThemeUpdated: (callback) => {
      themeListeners.add(callback);
      return () => {
        themeListeners.delete(callback);
      };
    },
    now: () => Date.UTC(2026, 0, 15, 9, 0, 0),
    timeZone: () => 'Europe/Madrid',
    random: (bytes) => new Uint8Array(bytes),
    ...overrides,
  };
  return { runtime, themeListeners };
}

test('id, esquemas y acciones de bandeja del contrato', () => {
  const module = createMementoModule();
  assert.equal(module.id, 'memento');
  assert.deepEqual(module.schemes, []);
  assert.deepEqual(module.trayEntries, [
    { id: 'new-event', label: 'Nuevo evento' },
    { id: 'sync', label: 'Sincronizar ahora' },
  ]);
});

test('con Sísifo bloqueado, el recordatorio no enseña nada del evento', () => {
  const notice = { title: 'Dentista', body: '10:00, Calle Mayor' };
  assert.deepEqual(noticeText(notice, true), { title: 'Recordatorio', body: '' });
  assert.deepEqual(noticeText(notice, false), notice);
});

test('statusFor resume el fallo, los cambios en cola y el estado sin insignia', () => {
  const base = {
    sync: { state: 'idle', lastSync: null, pending: 0, errors: [], conflicts: [] },
  } as unknown as AppSnapshot;

  assert.deepEqual(statusFor(base), { badge: 'none', detail: '' });
  assert.deepEqual(statusFor({ ...base, sync: { ...base.sync, pending: 1 } }), {
    badge: 'pending',
    detail: '1 cambio sin subir',
  });
  assert.deepEqual(statusFor({ ...base, sync: { ...base.sync, pending: 3 } }), {
    badge: 'pending',
    detail: '3 cambios sin subir',
  });
  assert.deepEqual(statusFor({ ...base, sync: { ...base.sync, state: 'error', pending: 3 } }), {
    badge: 'error',
    detail: 'La última sincronización falló',
  });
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

  createMementoModule().command('desconocido');

  assert.equal(avisos.length, 1);
  assert.match(String(avisos[0]), /desconocido/);
});

test('el IPC rechaza un remitente ajeno a la vista', async () => {
  const { ipcMain, handlers, listeners } = makeIpcMain();
  const vista = { nombre: 'vista de Memento' };
  let llamadas = 0;
  const api = {
    getSnapshot: async () => {
      llamadas += 1;
      return { ok: true };
    },
  } as unknown as ModuleIpcApi;
  const windowActions: string[] = [];

  registerMementoIpc({
    ipcMain,
    api,
    allowedSender: () => vista,
    windowAction: (action) => windowActions.push(action),
  });
  const handler = handlers.get('memento:getSnapshot');
  assert.ok(handler !== undefined);

  const ajeno = await handler({ sender: { nombre: 'otra vista' } });
  assert.deepEqual(ajeno, {
    ok: false,
    error: { message: 'Petición IPC rechazada: no procede de la ventana principal.' },
  });
  assert.equal(llamadas, 0);

  const propio = await handler({ sender: vista });
  assert.deepEqual(propio, { ok: true, value: { ok: true } });
  assert.equal(llamadas, 1);

  const onWindow = listeners.get('memento:window')?.[0];
  assert.ok(onWindow !== undefined);
  onWindow({ sender: { nombre: 'otra vista' } }, 'close');
  assert.deepEqual(windowActions, []);
  onWindow({ sender: vista }, 'close');
  assert.deepEqual(windowActions, ['close']);
});

test('cada snapshot avisa al anfitrión (setStatus) para refrescar la bandeja', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain, handlers } = makeIpcMain();
  const { runtime } = makeRuntime(ipcMain);
  const vista = { nombre: 'vista de Memento', send: () => {} };
  const statuses: AppStatus[] = [];
  const context: AppContext = {
    ...makeContext(dir),
    webContents: (() => vista) as unknown as AppContext['webContents'],
    setStatus: (status) => statuses.push(status),
  };
  const module = createMementoModuleWith(async () => runtime);
  t.after(() => module.stop());

  await module.start(context);
  const antes = statuses.length;
  assert.ok(antes >= 1, 'el arranque debería avisar al anfitrión');

  const update = handlers.get('memento:updateSettings');
  assert.ok(update !== undefined);
  await update({ sender: vista }, { weekNumbers: true });
  assert.ok(statuses.length > antes, 'un snapshot nuevo debería volver a avisar');
});

test('si start falla tras registrar IPC, suelta canales y tema; el segundo start no choca', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain, handlers, listeners } = makeIpcMain();
  const { runtime, themeListeners } = makeRuntime(ipcMain);
  const vista = { nombre: 'vista de Memento', send: () => {} };
  let intentos = 0;
  const context: AppContext = {
    ...makeContext(dir),
    webContents: (() => vista) as unknown as AppContext['webContents'],
    setLoginItem: () => {
      intentos += 1;
      if (intentos === 1) throw new Error('fallo simulado de arranque');
    },
  };
  const module = createMementoModuleWith(async () => runtime);
  t.after(() => module.stop());

  await assert.rejects(module.start(context), /fallo simulado de arranque/);
  assert.equal(handlers.size, 0, 'quedan handlers IPC tras el fallo');
  assert.equal(listeners.get('memento:window')?.length ?? 0, 0, 'queda el canal de ventana tras el fallo');
  assert.equal(themeListeners.size, 0, 'queda el listener de tema tras el fallo');

  await module.start(context);
  assert.ok(handlers.has('memento:getSnapshot'), 'el segundo start debería registrar los canales');

  await module.stop();
  assert.equal(handlers.size, 0, 'stop debería soltar los handlers');
  assert.equal(themeListeners.size, 0, 'stop debería soltar el listener de tema');
});

test('start con el bloqueo ocupado no carga Electron ni registra canales', async (t) => {
  const dir = await tempDataDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: process.pid, holder: 'Sisifo', startedAt: 1 }));

  let runtimeCargado = false;
  const module = createMementoModuleWith(async () => {
    runtimeCargado = true;
    throw new Error('no debería cargarse el runtime');
  });

  await assert.rejects(module.start(makeContext(dir)), (error: unknown) => {
    assert.ok(error instanceof AppLockedError);
    assert.equal(error.pid, process.pid);
    return true;
  });
  assert.equal(runtimeCargado, false);
});

test('command add-calendar trae la app al frente y envía el comando; no está en trayEntries', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain } = makeIpcMain();
  const { runtime } = makeRuntime(ipcMain);
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const vista = {
    nombre: 'vista de Memento',
    send: (channel: string, payload: unknown) => {
      sent.push({ channel, payload });
    },
  };
  let shown = 0;
  const context: AppContext = {
    ...makeContext(dir),
    webContents: (() => vista) as unknown as AppContext['webContents'],
    showApp: () => {
      shown += 1;
    },
  };
  const module = createMementoModuleWith(async () => runtime);
  t.after(() => module.stop());

  await module.start(context);
  const before = sent.length;
  module.command('add-calendar');

  assert.equal(shown, 1);
  assert.deepEqual(sent.slice(before), [{ channel: 'memento:command', payload: 'add-calendar' }]);
  assert.equal(module.trayEntries.some((entry) => entry.id === 'add-calendar'), false);
});

test('workFolders: Memento no depende de carpetas de trabajo', async () => {
  assert.deepEqual(await createMementoModule().workFolders('C:\\no-existe'), []);
});
