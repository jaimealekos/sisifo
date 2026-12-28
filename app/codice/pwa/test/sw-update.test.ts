import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isUpdateAvailable, SKIP_WAITING_MESSAGE } from '../src/sw-update.ts';

describe('isUpdateAvailable', () => {
  it('con un service worker en espera y controlador previo pide avisar', () => {
    assert.equal(isUpdateAvailable({ waiting: true, installed: false, hasController: true }), true);
  });

  it('con el service worker recién instalado y controlador previo pide avisar', () => {
    assert.equal(isUpdateAvailable({ waiting: false, installed: true, hasController: true }), true);
  });

  it('sin controlador previo es la primera instalación: no hay aviso', () => {
    assert.equal(isUpdateAvailable({ waiting: true, installed: false, hasController: false }), false);
    assert.equal(isUpdateAvailable({ waiting: false, installed: true, hasController: false }), false);
  });

  it('sin versión esperando ni instalada no hay aviso', () => {
    assert.equal(isUpdateAvailable({ waiting: false, installed: false, hasController: true }), false);
  });

  it('el mensaje para tomar el control es SKIP_WAITING', () => {
    assert.deepEqual(SKIP_WAITING_MESSAGE, { type: 'SKIP_WAITING' });
  });
});
