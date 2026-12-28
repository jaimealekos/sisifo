// Canales `gmail:*`, validación de argumentos y rechazo de remitentes ajenos. Sin Electron.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_CHANNELS, INVOKE_CHANNELS, asString, errorResult, invalid, okResult, validateInvokeArgs } from '../src/ipc.ts';
import { registerGmailIpc } from '../src/module-ipc.ts';
import type { GmailIpcApi } from '../src/module-ipc.ts';
import { makeIpcMain } from './support.ts';

describe('canales', () => {
  it('incluye la API pública y los eventos del contrato', () => {
    assert.deepEqual([...INVOKE_CHANNELS], [
      'init',
      'openExternal',
      'clearSession',
      'showDownload',
      'openDownload',
      'setContentTheme',
      'addAccount',
      'removeAccount',
      'renameAccount',
      'setActiveAccount',
    ]);
    assert.deepEqual([...EVENT_CHANNELS], [
      'command',
      'maximized',
      'download',
      'themeHint',
      'unread',
      'showAccount',
    ]);
  });
});

describe('validación de argumentos', () => {
  it('nombra el canal y qué se esperaba', () => {
    assert.throws(() => invalid('openExternal', 'url'), /gmail:openExternal.*url/);
    assert.equal(asString('hola', 'openExternal', 'url'), 'hola');
    assert.throws(() => asString(3, 'openExternal', 'url'), /gmail:openExternal/);
  });

  it('valida cada canal invoke', () => {
    assert.deepEqual(validateInvokeArgs('init', []), []);
    assert.deepEqual(validateInvokeArgs('openExternal', ['https://a.b/']), ['https://a.b/']);
    assert.throws(() => validateInvokeArgs('openExternal', [42]), /gmail:openExternal/);
    assert.deepEqual(validateInvokeArgs('clearSession', ['gmail']), ['gmail']);
    assert.throws(() => validateInvokeArgs('clearSession', [42]), /gmail:clearSession/);
    assert.deepEqual(validateInvokeArgs('showDownload', ['1']), ['1']);
    assert.throws(() => validateInvokeArgs('showDownload', [42]), /gmail:showDownload/);
    assert.deepEqual(validateInvokeArgs('openDownload', ['1']), ['1']);
    assert.throws(() => validateInvokeArgs('openDownload', [42]), /gmail:openDownload/);
    assert.deepEqual(validateInvokeArgs('setContentTheme', ['google']), ['google']);
    assert.throws(() => validateInvokeArgs('setContentTheme', ['x']), /gmail:setContentTheme/);
    assert.deepEqual(validateInvokeArgs('addAccount', ['outlook']), ['outlook']);
    assert.throws(() => validateInvokeArgs('addAccount', ['otro']), /gmail:addAccount/);
    assert.deepEqual(validateInvokeArgs('removeAccount', ['m-1']), ['m-1']);
    assert.throws(() => validateInvokeArgs('removeAccount', [1]), /gmail:removeAccount/);
    assert.deepEqual(validateInvokeArgs('renameAccount', ['m-1', 'Casa']), ['m-1', 'Casa']);
    assert.throws(() => validateInvokeArgs('renameAccount', ['m-1', 3]), /gmail:renameAccount/);
    assert.deepEqual(validateInvokeArgs('setActiveAccount', ['m-1']), ['m-1']);
    assert.throws(() => validateInvokeArgs('setActiveAccount', [1]), /gmail:setActiveAccount/);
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
    const vista = { nombre: 'vista de Gmail' };
    let llamadas = 0;
    const api = {
      init: async () => {
        llamadas += 1;
        return { home: 'x', compose: 'y', partition: 'persist:gmail', maximized: false };
      },
    } as unknown as GmailIpcApi;
    const windowActions: string[] = [];

    registerGmailIpc({
      ipcMain,
      api,
      allowedSender: () => vista,
      windowAction: (action) => windowActions.push(action),
    });

    const handler = handlers.get('gmail:init');
    assert.ok(handler !== undefined);

    const ajeno = await handler({ sender: { nombre: 'otra vista' } });
    assert.deepEqual(ajeno, {
      ok: false,
      error: { message: 'Petición IPC rechazada: no procede de la vista de Gmail.' },
    });
    assert.equal(llamadas, 0);

    const propio = await handler({ sender: vista });
    assert.equal((propio as { ok: boolean }).ok, true);
    assert.equal(llamadas, 1);

    const onWindow = listeners.get('gmail:window')?.[0];
    assert.ok(onWindow !== undefined);
    onWindow({ sender: { nombre: 'otra vista' } }, 'close');
    assert.deepEqual(windowActions, []);
    onWindow({ sender: vista }, 'close');
    onWindow({ sender: vista }, 'destroy');
    assert.deepEqual(windowActions, ['close']);
  });
});
