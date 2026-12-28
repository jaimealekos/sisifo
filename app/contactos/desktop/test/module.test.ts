// Pruebas del módulo de Contactos: contrato de suite, comandos, bloqueo y estado de insignia.
// Sin Electron: el runtime se dobla con un `ipcMain` falso.

import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Snapshot } from '@contactos/app/platform';
import { AppLockedError } from '../src/app-lock.ts';
import { INVOKE_CHANNELS } from '../src/ipc.ts';
import { createContactosModule, createContactosModuleWith, statusFor } from '../src/module.ts';
import type { IpcMainLike } from '../src/module-ipc.ts';
import type { ModuleRuntime } from '../src/module-electron.ts';
import type { AppContext, AppStatus } from '../src/suite-contract.ts';
import { DEFAULT_NOW, fakeCrypto, tempDataDir } from './support.ts';

type IpcListener = (event: { sender: unknown }, ...args: unknown[]) => unknown;
type IpcEventListener = (event: { sender: unknown }, ...args: unknown[]) => void;

function makeIpcMain(): {
  ipcMain: IpcMainLike;
  handlers: Map<string, IpcListener>;
  listeners: Map<string, IpcEventListener[]>;
} {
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
    http: async () => ({ status: 200, headers: {}, body: '' }),
    crypto: fakeCrypto,
    openExternal: async () => {},
    pickOpenVcf: async () => null,
    pickSaveVcf: async () => null,
    now: () => DEFAULT_NOW,
    random: (bytes) => new Uint8Array(bytes),
    fetchPhoto: async () => {
      throw new Error('sin red');
    },
  };
}

function makeContext(
  dataDir: string,
  sent: unknown[][] = [],
  hooks: { showApp?: () => void; setStatus?: (status: AppStatus) => void } = {},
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
    setLoginItem: () => {},
  };
}

function baseSnapshot(): Snapshot {
  return {
    accounts: [],
    books: [],
    contacts: [],
    conflicts: [],
    settings: {
      sortBy: 'given',
      googleClientId: '',
      googleClientSecret: '',
      microsoftClientId: '',
      portableSecrets: false,
    },
    secretsPersist: true,
  };
}

describe('statusFor', () => {
  it('prioriza error, luego conflictos y luego cambios pendientes', () => {
    const base = baseSnapshot();
    assert.deepEqual(statusFor(base), { badge: 'none', detail: '' });
    assert.deepEqual(
      statusFor({
        ...base,
        contacts: [{
          bookId: 'b',
          remoteId: 'r',
          fields: {} as Snapshot['contacts'][0]['fields'],
          photo: null,
          pending: { state: 'waiting' },
        }],
      }),
      { badge: 'pending', detail: '1 cambio sin subir' },
    );
    assert.deepEqual(
      statusFor({ ...base, conflicts: [{ id: 'c1', name: 'Ana', at: 1 }] }),
      { badge: 'conflict', detail: '1 conflicto sin resolver' },
    );
    assert.deepEqual(
      statusFor({
        ...base,
        accounts: [{
          id: 'a',
          provider: 'google',
          label: 'ana',
          state: 'needsAuth',
          message: 'Reconecta',
          lastSync: null,
        }],
        conflicts: [{ id: 'c1', name: 'Ana', at: 1 }],
      }),
      { badge: 'error', detail: 'Revisa tus cuentas' },
    );
  });
});

describe('módulo AppModule', () => {
  it('id, esquemas, acciones de bandeja y workFolders', async () => {
    const module = createContactosModule();
    assert.equal(module.id, 'contactos');
    assert.deepEqual(module.schemes, []);
    assert.deepEqual(module.trayEntries, [{ id: 'new-contact', label: 'Nuevo contacto' }]);
    assert.deepEqual(await module.workFolders('C:\\no-existe'), []);
  });

  it('command envía los cuatro comandos y avisa de uno desconocido', async (t) => {
    const dir = await tempDataDir(t);
    const { ipcMain } = makeIpcMain();
    const sent: unknown[][] = [];
    let shown = 0;
    const module = createContactosModuleWith(async () => makeRuntime(ipcMain));
    t.after(async () => {
      await module.stop();
    });
    await module.start(makeContext(dir, sent, {
      showApp: () => {
        shown += 1;
      },
    }));
    const before = sent.length;
    module.command('new-contact');
    module.command('add-account');
    module.command('search');
    module.command('sync');
    assert.equal(shown, 3);
    assert.deepEqual(sent.slice(before), [
      ['contactos:command', 'new-contact'],
      ['contactos:command', 'add-account'],
      ['contactos:command', 'search'],
      ['contactos:command', 'sync'],
    ]);

    const avisos: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      avisos.push(args[0]);
    };
    t.after(() => {
      console.warn = original;
    });
    module.command('desconocido');
    assert.equal(avisos.length, 1);
    assert.match(String(avisos[0]), /desconocido/);
  });

  it('start toma el bloqueo, registra todos los canales contactos:* y stop los suelta', async (t) => {
    const dir = await tempDataDir(t);
    const { ipcMain, handlers } = makeIpcMain();
    const module = createContactosModuleWith(async () => makeRuntime(ipcMain));
    t.after(async () => {
      await module.stop();
    });

    await module.start(makeContext(dir));
    assert.equal(existsSync(join(dir, 'app.lock')), true);
    assert.equal(handlers.size, INVOKE_CHANNELS.length);
    for (const channel of handlers.keys()) {
      assert.ok(channel.startsWith('contactos:'), channel);
    }

    await module.stop();
    await module.stop();
    assert.equal(handlers.size, 0);
    assert.equal(existsSync(join(dir, 'app.lock')), false);

    await module.start(makeContext(dir));
    assert.equal(handlers.has('contactos:getSnapshot'), true);
    await module.stop();
  });

  it('start con el bloqueo ocupado no carga el runtime ni registra canales', async (t) => {
    const dir = await tempDataDir(t);
    await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: process.pid, holder: 'Sisifo', startedAt: 1 }));
    const { ipcMain, handlers } = makeIpcMain();
    let loaded = false;
    const module = createContactosModuleWith(async () => {
      loaded = true;
      return makeRuntime(ipcMain);
    });

    await assert.rejects(module.start(makeContext(dir)), (error: unknown) => {
      assert.ok(error instanceof AppLockedError);
      assert.equal(error.pid, process.pid);
      return true;
    });
    assert.equal(loaded, false);
    assert.equal(handlers.size, 0);
  });
});

test('maximizedChanged y windowFocused no fallan sin ventana', async (t) => {
  const dir = await tempDataDir(t);
  const { ipcMain } = makeIpcMain();
  const module = createContactosModuleWith(async () => makeRuntime(ipcMain));
  t.after(async () => {
    await module.stop();
  });
  module.windowFocused();
  module.maximizedChanged(true);
  await module.start(makeContext(dir));
  module.windowFocused();
  module.maximizedChanged(false);
});
