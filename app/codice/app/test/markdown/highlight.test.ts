import './../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { highlightCode, parseWikilink, slugify } from '../../src/markdown/index.ts';

describe('highlightCode', () => {
  it('colorea TypeScript con clases tok-* (criterio 11)', () => {
    assert.match(highlightCode('const a = 1', 'ts'), /class="tok-keyword"/);
  });

  it('un lenguaje desconocido se escapa (criterio 11)', () => {
    const html = highlightCode('<b>hola</b>', 'nolang');
    assert.equal(html, '&lt;b&gt;hola&lt;/b&gt;');
  });

  it('los alias sin analizador se tratan como lenguaje desconocido', () => {
    assert.equal(highlightCode('echo hola', 'sh'), 'echo hola');
    assert.equal(highlightCode('def x', 'rb'), 'def x');
  });
});

describe('slugify', () => {
  it('genera slugs al estilo Obsidian y desambigua repetidos (criterio 12)', () => {
    const used = new Set<string>();
    assert.equal(slugify('Hola Mundo!', used), 'hola-mundo');
    assert.equal(slugify('Hola Mundo!', used), 'hola-mundo-1');
  });
});

describe('parseWikilink', () => {
  it('separa destino, encabezado, alias e incrustación', () => {
    assert.deepEqual(parseWikilink('Carpeta/Nota#Pasos|texto', true), {
      target: 'Carpeta/Nota',
      heading: 'Pasos',
      alias: 'texto',
      embed: true,
    });
  });
});
