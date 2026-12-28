// Nombre único de descarga y registro acotado. Sin Electron ni disco.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_REMEMBERED_DOWNLOADS, DownloadRegistry, uniqueDownloadPath } from '../src/downloads.ts';

function existing(...paths: string[]): (path: string) => boolean {
  const set = new Set(paths);
  return (path) => set.has(path);
}

describe('uniqueDownloadPath', () => {
  it('usa el mismo nombre si está libre', () => {
    assert.equal(uniqueDownloadPath('C:/d', 'a.pdf', existing()), 'C:\\d\\a.pdf');
  });

  it('prueba sufijos cuando el nombre ya existe', () => {
    assert.equal(uniqueDownloadPath('C:/d', 'a.pdf', existing('C:\\d\\a.pdf')), 'C:\\d\\a (1).pdf');
    assert.equal(
      uniqueDownloadPath('C:/d', 'a.pdf', existing('C:\\d\\a.pdf', 'C:\\d\\a (1).pdf')),
      'C:\\d\\a (2).pdf',
    );
  });

  it('limpia caracteres no válidos y vacío pasa a «descarga»', () => {
    assert.equal(uniqueDownloadPath('C:/d', 'con:ta?.txt', existing()), 'C:\\d\\conta.txt');
    assert.equal(uniqueDownloadPath('C:/d', '', existing()), 'C:\\d\\descarga');
  });
});

describe('DownloadRegistry', () => {
  it('guarda y recupera; descarta las más viejas al pasar del tope', () => {
    const registry = new DownloadRegistry();
    registry.add('1', 'C:/d/a.pdf');
    assert.equal(registry.get('1'), 'C:/d/a.pdf');
    for (let index = 0; index <= MAX_REMEMBERED_DOWNLOADS; index += 1) {
      registry.add(`x${index}`, `C:/d/${index}.pdf`);
    }
    assert.equal(registry.get('1'), null);
    assert.equal(registry.get('nope'), null);
  });
});
