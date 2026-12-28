import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '../src/hash.ts';

describe('sha256Hex', () => {
  it('calcula el hash del contenido vacío', async () => {
    assert.equal(await sha256Hex(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('calcula el hash de "abc"', async () => {
    assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
