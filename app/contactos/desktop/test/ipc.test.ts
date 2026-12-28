// Criterio 7: canales `contactos:*`, validación estricta de argumentos en todos los canales
// y rechazo de un remitente ajeno. Sin Electron: `ipcMain` se dobla con un mapa de handlers.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFields } from '@contactos/core';
import {
  EVENT_CHANNELS,
  INVOKE_CHANNELS,
  asContactFields,
  asSettingsPatch,
  errorResult,
  invalid,
  okResult,
  validateInvokeArgs,
} from '../src/ipc.ts';
import type { InvokeChannel } from '../src/ipc.ts';
import { registerContactosIpc } from '../src/module-ipc.ts';
import type { ContactosIpcDeps, IpcMainLike } from '../src/module-ipc.ts';
import type { HostApi } from '../src/host/host.ts';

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

const fields = emptyFields();
const validArgs: Record<InvokeChannel, unknown[]> = {
  getSnapshot: [],
  getPhotos: [['b1', 'b2']],
  addCardDav: [{ provider: 'icloud', server: 'https://contacts.icloud.com/', username: 'ana', password: 'secreta' }],
  addOAuth: ['microsoft'],
  cancelOAuth: [],
  reconnect: ['a1', null],
  removeAccount: ['a1'],
  setBookVisible: ['b1', true],
  createContact: ['b1', fields],
  updateContact: ['b1', 'r1', fields],
  removeContact: ['b1', 'r1'],
  reapplyConflict: ['c1'],
  dismissConflict: ['c1'],
  syncNow: [],
  updateSettings: [{ sortBy: 'family', googleClientId: 'id', portableSecrets: true }],
  importVcf: ['b1'],
  takeOpenRequest: [],
  importOpened: ['f1', 'b1'],
  exportVcf: [['b1', 'b2']],
  openLink: ['https://example.com'],
};

const invalidArgs: Record<InvokeChannel, unknown[]> = {
  getSnapshot: ['sobra'],
  getPhotos: [['b1', 3]],
  addCardDav: [{ provider: 'google', server: 'x', username: 'a', password: 'b' }],
  addOAuth: ['icloud'],
  cancelOAuth: [1],
  reconnect: ['a1', 4],
  removeAccount: [null],
  setBookVisible: ['b1', 'sí'],
  createContact: ['b1', { ...fields, emails: 'no' }],
  updateContact: ['b1', 'r1', null],
  removeContact: ['b1', null],
  reapplyConflict: [null],
  dismissConflict: [3],
  syncNow: [true],
  updateSettings: [{ desconocido: 1 }],
  importVcf: [1],
  takeOpenRequest: [1],
  importOpened: ['f1'],
  exportVcf: [['b1', 2]],
  openLink: [42],
};

describe('canales', () => {
  it('incluye todos los canales invoke y los eventos del contrato', () => {
    assert.deepEqual([...INVOKE_CHANNELS], [
      'getSnapshot',
      'getPhotos',
      'addCardDav',
      'addOAuth',
      'cancelOAuth',
      'reconnect',
      'removeAccount',
      'setBookVisible',
      'createContact',
      'updateContact',
      'removeContact',
      'reapplyConflict',
      'dismissConflict',
      'syncNow',
      'updateSettings',
      'importVcf',
      'takeOpenRequest',
      'importOpened',
      'exportVcf',
      'openLink',
    ]);
    assert.deepEqual([...EVENT_CHANNELS], ['snapshot', 'command', 'maximized']);
  });
});

describe('validación de argumentos', () => {
  it('acepta los argumentos válidos de todos los canales', () => {
    for (const channel of INVOKE_CHANNELS) {
      assert.doesNotThrow(() => validateInvokeArgs(channel, validArgs[channel]), channel);
    }
  });

  it('rechaza argumentos mal formados en todos los canales', () => {
    for (const channel of INVOKE_CHANNELS) {
      assert.throws(
        () => validateInvokeArgs(channel, invalidArgs[channel]),
        /Petición no válida:/,
        channel,
      );
    }
  });

  it('valida campos de contacto, etiquetas y fechas', () => {
    assert.deepEqual(validateInvokeArgs('createContact', ['b', fields]), ['b', fields]);
    assert.throws(
      () => asContactFields({ ...fields, emails: [{ value: 'a', kind: 'raro', label: null }] }, 'fields'),
      /fields\.emails\[0\]\.kind/,
    );
    assert.throws(
      () => asContactFields({ ...fields, birthday: { year: null, month: 13, day: 1 } }, 'fields'),
      /fields\.birthday\.month/,
    );
    assert.throws(
      () => asContactFields({ ...fields, extra: true }, 'fields'),
      /fields\.extra/,
    );
  });

  it('asSettingsPatch solo admite las claves de ContactosSettings', () => {
    assert.deepEqual(asSettingsPatch({ sortBy: 'given' }, 'patch'), { sortBy: 'given' });
    assert.throws(() => asSettingsPatch({ sortBy: 'otro' }, 'patch'), /patch\.sortBy/);
    assert.throws(() => asSettingsPatch({ googleClientSecret: 1 }, 'patch'), /patch\.googleClientSecret/);
    assert.throws(() => asSettingsPatch({ startWithWindows: true }, 'patch'), /patch\.startWithWindows/);
  });

  it('el mensaje nombra el campo y el resultado envuelve éxito y fallo', () => {
    assert.throws(() => invalid('x'), /^Error: Petición no válida: x\.$/);
    assert.deepEqual(okResult(7), { ok: true, value: 7 });
    assert.deepEqual(errorResult(new Error('boom')), { ok: false, error: { message: 'boom' } });
    assert.deepEqual(errorResult('texto'), { ok: false, error: { message: 'texto' } });
  });
});

describe('registro de canales', () => {
  it('rechaza un remitente ajeno en todos los canales y acepta el propio', async (t) => {
    const originalError = console.error;
    console.error = () => {};
    t.after(() => {
      console.error = originalError;
    });
    const { ipcMain, handlers, listeners } = makeIpcMain();
    const vista = { nombre: 'vista de Contactos' };
    let llamadas = 0;
    const api = new Proxy({}, {
      get: (_target, prop: string) => async () => {
        llamadas += 1;
        return prop;
      },
    }) as unknown as HostApi;
    const windowActions: string[] = [];
    const deps: ContactosIpcDeps = {
      ipcMain,
      api,
      allowedSender: () => vista,
      windowAction: (action) => windowActions.push(action),
    };
    const detach = registerContactosIpc(deps);

    assert.equal(handlers.size, INVOKE_CHANNELS.length);
    for (const channel of INVOKE_CHANNELS) {
      const handler = handlers.get(`contactos:${channel}`);
      assert.ok(handler !== undefined, channel);
      const ajeno = await handler({ sender: { nombre: 'otra vista' } }, ...validArgs[channel]);
      assert.deepEqual(ajeno, {
        ok: false,
        error: { message: 'Petición IPC rechazada: no procede de la ventana principal.' },
      }, channel);
    }
    assert.equal(llamadas, 0);

    const propio = await handlers.get('contactos:getSnapshot')!({ sender: vista });
    assert.deepEqual(propio, { ok: true, value: 'getSnapshot' });
    assert.equal(llamadas, 1);

    for (const channel of INVOKE_CHANNELS) {
      const handler = handlers.get(`contactos:${channel}`)!;
      const malos = await handler({ sender: vista }, ...invalidArgs[channel]);
      assert.equal((malos as { ok: boolean }).ok, false, channel);
    }
    assert.equal(llamadas, 1, 'un argumento inválido no debe llamar a la API');

    const onWindow = listeners.get('contactos:window')?.[0];
    assert.ok(onWindow !== undefined);
    onWindow({ sender: { nombre: 'otra vista' } }, 'close');
    onWindow({ sender: vista }, 'inventada');
    assert.deepEqual(windowActions, []);
    onWindow({ sender: vista }, 'close');
    assert.deepEqual(windowActions, ['close']);

    detach();
    assert.equal(handlers.size, 0);
    assert.equal(listeners.get('contactos:window')?.length ?? 0, 0);
  });
});
