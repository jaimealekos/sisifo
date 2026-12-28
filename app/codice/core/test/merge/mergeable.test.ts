import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isMergeablePath, decodeText, encodeText } from '../../src/merge/mergeable.ts';

describe('isMergeablePath', () => {
  const mergeable = ['a.md', 'B.TXT', '.codice/icons.json', 'nota.markdown', 'd.canvas', 'e.css', 'f.csv', 'g.yml', 'h.yaml'];
  const notMergeable = ['foto.png', 'doc.pdf', 'Sin extensión', 'binario.exe', 'carpeta/'];

  for (const path of mergeable) {
    it(`acepta «${path}»`, () => {
      assert.equal(isMergeablePath(path), true);
    });
  }
  for (const path of notMergeable) {
    it(`rechaza «${path}»`, () => {
      assert.equal(isMergeablePath(path), false);
    });
  }
});

describe('decodeText', () => {
  it('decodifica UTF-8 válido', () => {
    assert.equal(decodeText(encodeText('hola ñ')), 'hola ñ');
  });
  it('devuelve null para bytes que no son UTF-8', () => {
    assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x00])), null);
  });
  it('conserva el BOM si lo hay', () => {
    assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), '\uFEFFA');
  });
});

describe('encodeText', () => {
  it('codifica en UTF-8', () => {
    assert.deepEqual(encodeText('A'), new Uint8Array([0x41]));
  });
});
