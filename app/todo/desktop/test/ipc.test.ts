// Criterio de aceptación 9: canales `todo:*`, validación de argumentos por canal y rechazo de un
// remitente ajeno. Sin Electron: `ipcMain` se dobla con un mapa de handlers.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_CHANNELS,
  INVOKE_CHANNELS,
  asBoolean,
  asSettingsPatch,
  asString,
  errorResult,
  invalid,
  okResult,
  validateInvokeArgs,
} from '../src/ipc.ts';
import { registerTodoIpc } from '../src/module-ipc.ts';
import type { IpcMainLike, TodoIpcApi } from '../src/module-ipc.ts';

type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;
type IpcEventListener = (event: { sender: unknown }, ...args: unknown[]) => void;

interface FakeIpcMain {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
  listeners: Map<string, IpcEventListener[]>;
}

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

describe('canales', () => {
  it('incluye la API pública y los eventos del contrato', () => {
    assert.deepEqual([...INVOKE_CHANNELS], [
      'getState',
      'pickFolder',
      'saveTasks',
      'getAges',
      'updateSettings',
      'pickImport',
    ]);
    assert.deepEqual([...EVENT_CHANNELS], ['fileChanged', 'command', 'maximized', 'openResult']);
  });
});

describe('validación de argumentos', () => {
  it('nombra el canal y qué se esperaba', () => {
    assert.throws(() => invalid('saveTasks', 'markdown'), /todo:saveTasks.*markdown/);
    assert.equal(asString('hola', 'saveTasks', 'markdown'), 'hola');
    assert.throws(() => asString(3, 'saveTasks', 'markdown'), /todo:saveTasks/);
    assert.equal(asBoolean(true, 'updateSettings', 'booleano'), true);
    assert.throws(() => asBoolean('sí', 'updateSettings', 'booleano'), /todo:updateSettings/);
  });

  it('asSettingsPatch acepta solo startWithWindows', () => {
    assert.deepEqual(asSettingsPatch({ startWithWindows: false }, 'updateSettings'), { startWithWindows: false });
    assert.deepEqual(asSettingsPatch({}, 'updateSettings'), {});
    assert.throws(() => asSettingsPatch({ colorMode: 'light' }, 'updateSettings'), /colorMode/);
    assert.throws(() => asSettingsPatch({ startWithWindows: 'sí' }, 'updateSettings'), /todo:updateSettings/);
    assert.throws(() => asSettingsPatch({ tema: 'oscuro' }, 'updateSettings'), /tema/);
    assert.throws(() => asSettingsPatch(null, 'updateSettings'), /todo:updateSettings/);
  });

  it('saveTasks exige un Markdown de texto y updateSettings un objeto válido', () => {
    assert.deepEqual(validateInvokeArgs('saveTasks', ['# Tareas\n']), ['# Tareas\n']);
    assert.throws(() => validateInvokeArgs('saveTasks', [42]), /todo:saveTasks/);
    assert.deepEqual(validateInvokeArgs('updateSettings', [{ startWithWindows: true }]), [{ startWithWindows: true }]);
    assert.throws(() => validateInvokeArgs('updateSettings', [{ otra: 1 }]), /todo:updateSettings/);
    assert.deepEqual(validateInvokeArgs('getState', []), []);
    assert.deepEqual(validateInvokeArgs('pickFolder', []), []);
    assert.deepEqual(validateInvokeArgs('pickImport', []), []);
  });
});

describe('resultado de IPC', () => {
  it('envuelve el éxito y el fallo', () => {
    assert.deepEqual(okResult(7), { ok: true, value: 7 });
    assert.deepEqual(errorResult(new Error('boom')), { ok: false, error: { message: 'boom' } });
    assert.deepEqual(errorResult('texto'), { ok: false, error: { message: 'texto' } });
  });
});

describe('registro de canales', () => {
  it('un remitente ajeno se rechaza y el propio responde', async () => {
    const { ipcMain, handlers, listeners } = makeIpcMain();
    const vista = { nombre: 'vista de To-do' };
    let llamadas = 0;
    const api = {
      getState: async () => {
        llamadas += 1;
        return { folder: null };
      },
    } as unknown as TodoIpcApi;
    const windowActions: string[] = [];

    registerTodoIpc({
      ipcMain,
      api,
      allowedSender: () => vista,
      windowAction: (action) => windowActions.push(action),
    });

    const handler = handlers.get('todo:getState');
    assert.ok(handler !== undefined);

    const ajeno = await handler({ sender: { nombre: 'otra vista' } });
    assert.deepEqual(ajeno, {
      ok: false,
      error: { message: 'Petición IPC rechazada: no procede de la ventana principal.' },
    });
    assert.equal(llamadas, 0);

    const propio = await handler({ sender: vista });
    assert.deepEqual(propio, { ok: true, value: { folder: null } });
    assert.equal(llamadas, 1);

    const onWindow = listeners.get('todo:window')?.[0];
    assert.ok(onWindow !== undefined);
    onWindow({ sender: { nombre: 'otra vista' } }, 'close');
    assert.deepEqual(windowActions, []);
    onWindow({ sender: vista }, 'close');
    assert.deepEqual(windowActions, ['close']);
  });

  it('todo:getAges rechaza a un remitente ajeno y responde al propio', async () => {
    const { ipcMain, handlers } = makeIpcMain();
    const vista = { nombre: 'vista de To-do' };
    const api = { getAges: async () => ({ A: '2026-01-01' }) } as unknown as TodoIpcApi;
    registerTodoIpc({ ipcMain, api, allowedSender: () => vista, windowAction: () => {} });

    const handler = handlers.get('todo:getAges');
    assert.ok(handler !== undefined);
    assert.deepEqual(await handler({ sender: { nombre: 'otra vista' } }), {
      ok: false,
      error: { message: 'Petición IPC rechazada: no procede de la ventana principal.' },
    });
    assert.deepEqual(await handler({ sender: vista }), { ok: true, value: { A: '2026-01-01' } });
  });

  it('saveTasks con un número devuelve el error de validación', async () => {
    const { ipcMain, handlers } = makeIpcMain();
    const vista = { nombre: 'vista de To-do' };
    const api = { saveTasks: async () => {} } as unknown as TodoIpcApi;
    registerTodoIpc({ ipcMain, api, allowedSender: () => vista, windowAction: () => {} });

    const handler = handlers.get('todo:saveTasks');
    assert.ok(handler !== undefined);
    const result = await handler({ sender: vista }, 42) as { ok: boolean; error?: { message: string } };
    assert.equal(result.ok, false);
    assert.match(result.error?.message ?? '', /todo:saveTasks/);
  });
});
