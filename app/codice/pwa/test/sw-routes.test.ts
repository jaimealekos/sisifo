import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRequest, mimeType } from '../src/sw-routes.ts';

const ORIGIN = 'https://codice.example';
const url = (path: string): URL => new URL(path, ORIGIN);

describe('classifyRequest', () => {
  it('/api/v1/vaults es api (nunca se cachea)', () => {
    assert.deepEqual(classifyRequest(url('/api/v1/vaults'), ORIGIN), { kind: 'api' });
  });

  it('/api sin barra también es api', () => {
    assert.deepEqual(classifyRequest(url('/api'), ORIGIN), { kind: 'api' });
  });

  it('/assets/index-1a2b.js es asset (recursos con hash)', () => {
    assert.deepEqual(classifyRequest(url('/assets/index-1a2b.js'), ORIGIN), { kind: 'asset' });
  });

  it('/ y /vault/x son app-shell (navegación de la SPA)', () => {
    assert.deepEqual(classifyRequest(url('/'), ORIGIN), { kind: 'app-shell' });
    assert.deepEqual(classifyRequest(url('/vault/x'), ORIGIN), { kind: 'app-shell' });
  });

  it('/vault-file/<localId>/<ruta> decodifica la ruta', () => {
    assert.deepEqual(classifyRequest(url('/vault-file/abc/Diario%2Fhoy.png'), ORIGIN), {
      kind: 'vault-file',
      localId: 'abc',
      path: 'Diario/hoy.png',
    });
  });

  it('otro origen no se intercepta: asset', () => {
    assert.deepEqual(classifyRequest(new URL('https://otro.example/vault-file/abc/x'), ORIGIN), { kind: 'asset' });
  });

  it('un «..» codificado en vault-file es api (no sale de la carpeta del vault)', () => {
    assert.deepEqual(classifyRequest(url('/vault-file/abc/..%2Fsecreto.md'), ORIGIN), { kind: 'api' });
    assert.deepEqual(classifyRequest(url('/vault-file/abc/%2e%2e/secreto.md'), ORIGIN), { kind: 'api' });
  });

  it('un «..» codificado en la navegación es api, nunca app-shell', () => {
    assert.deepEqual(classifyRequest(url('/vault/..%2Fsecreto.md'), ORIGIN), { kind: 'api' });
    assert.deepEqual(classifyRequest(url('/..%2Fetc%2Fpasswd'), ORIGIN), { kind: 'api' });
  });
});

describe('mimeType', () => {
  it('reconoce la extensión sin distinguir mayúsculas', () => {
    assert.equal(mimeType('a.PNG'), 'image/png');
    assert.equal(mimeType('foto/verano.jpg'), 'image/jpeg');
  });

  it('desconocida o sin extensión → application/octet-stream', () => {
    assert.equal(mimeType('nota.xyz'), 'application/octet-stream');
    assert.equal(mimeType('LEEME'), 'application/octet-stream');
  });
});
