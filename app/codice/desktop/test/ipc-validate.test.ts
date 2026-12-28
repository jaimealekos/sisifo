import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  asRemoteVault,
  asSettings,
  asString,
  asStringArray,
  asUint8Array,
  asVaultRef,
  assertVaultName,
  isExternalUrl,
  isOwnOrigin,
} from '../src/ipc-validate.ts';

const CH = 'vault:test';

describe('assertVaultName', () => {
  it('acepta un nombre normal', () => {
    assert.doesNotThrow(() => assertVaultName('Cuaderno', CH));
  });

  it('rechaza el nombre vacío', () => {
    assert.throws(() => assertVaultName('', CH), /vacío/);
  });

  it('rechaza separadores de ruta, tanto «/» como «\\»', () => {
    assert.throws(() => assertVaultName('a/b', CH), /separadores/);
    assert.throws(() => assertVaultName('a\\b', CH), /separadores/);
  });

  it('rechaza «..» y otros segmentos de recorrido', () => {
    assert.throws(() => assertVaultName('..', CH), /no está permitido/);
    assert.throws(() => assertVaultName('a/..', CH), /separadores/);
  });

  it('rechaza nombres reservados de Windows, con o sin extensión', () => {
    assert.throws(() => assertVaultName('CON', CH), /reservado/);
    assert.throws(() => assertVaultName('con.txt', CH), /reservado/);
    assert.throws(() => assertVaultName('COM1', CH), /reservado/);
    assert.throws(() => assertVaultName('aux', CH), /reservado/);
  });

  it('indica el canal en el mensaje', () => {
    assert.throws(() => assertVaultName('a/b', CH), /vault:test/);
  });
});

describe('validadores de tipos', () => {
  it('asString exige texto', () => {
    assert.equal(asString('hola', CH, 'x'), 'hola');
    assert.throws(() => asString(123, CH, 'x'), /debe ser texto/);
    assert.throws(() => asString(null, CH, 'x'), /debe ser texto/);
  });

  it('asUint8Array exige Uint8Array y conserva la referencia', () => {
    const bytes = new Uint8Array([1, 2]);
    assert.equal(asUint8Array(bytes, CH, 'data'), bytes);
    assert.throws(() => asUint8Array([1, 2], CH, 'data'), /Uint8Array/);
    assert.throws(() => asUint8Array('x', CH, 'data'), /Uint8Array/);
  });

  it('asStringArray exige una lista de textos', () => {
    assert.deepEqual(asStringArray(['.md', '.txt'], CH, 'ext'), ['.md', '.txt']);
    assert.throws(() => asStringArray('x', CH, 'ext'), /lista de textos/);
    assert.throws(() => asStringArray([1, 2], CH, 'ext'), /debe ser texto/);
  });

  it('asVaultRef valida la forma y devuelve el objeto', () => {
    const ref = { localId: 'a', name: 'Cuaderno', folder: 'C:/notas', remoteVaultId: null };
    assert.deepEqual(asVaultRef(ref, CH), ref);
    assert.throws(() => asVaultRef(null, CH), /debe ser un objeto/);
    assert.throws(() => asVaultRef({ name: 'x' }, CH), /localId/);
    assert.throws(() => asVaultRef({ localId: 'a', name: 'x', folder: 1, remoteVaultId: null }, CH), /folder/);
  });

  it('asRemoteVault valida id, name y files', () => {
    const remote = { id: 'Cuaderno', name: 'Cuaderno', files: 3 };
    assert.deepEqual(asRemoteVault(remote, CH), remote);
    assert.throws(() => asRemoteVault({ id: 'a', name: 'x', files: '3' }, CH), /número/);
  });

  it('asSettings exige un objeto', () => {
    const settings = { deviceName: 'EQUIPO' };
    assert.equal(asSettings(settings, CH), settings);
    assert.throws(() => asSettings(null, CH), /debe ser un objeto/);
    assert.throws(() => asSettings([], CH), /debe ser un objeto/);
  });
});

describe('isExternalUrl', () => {
  it('solo permite http, https y mailto', () => {
    assert.equal(isExternalUrl('https://ejemplo.com'), true);
    assert.equal(isExternalUrl('http://127.0.0.1:8787'), true);
    assert.equal(isExternalUrl('mailto:hola@ejemplo.com'), true);
    assert.equal(isExternalUrl('file:///C:/Windows/x'), false);
    assert.equal(isExternalUrl('javascript:alert(1)'), false);
    assert.equal(isExternalUrl('no es una url'), false);
  });
});

describe('isOwnOrigin', () => {
  it('acepta el mismo origen', () => {
    assert.equal(isOwnOrigin('https://app.ejemplo.com/otra', 'https://app.ejemplo.com/actual'), true);
  });

  it('rechaza otro origen', () => {
    assert.equal(isOwnOrigin('https://malo.ejemplo.com/x', 'https://app.ejemplo.com/actual'), false);
  });

  it('rechaza otro protocolo', () => {
    assert.equal(isOwnOrigin('http://app.ejemplo.com/x', 'https://app.ejemplo.com/actual'), false);
  });

  it('en file: solo acepta la misma página', () => {
    assert.equal(isOwnOrigin('file:///C:/app/index.html', 'file:///C:/app/index.html'), true);
    assert.equal(isOwnOrigin('file:///C:/Windows/otro.html', 'file:///C:/app/index.html'), false);
  });

  it('rechaza una URL inválida sin lanzar', () => {
    assert.equal(isOwnOrigin('no es una url', 'https://app.ejemplo.com/actual'), false);
  });
});
