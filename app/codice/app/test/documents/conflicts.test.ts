import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { combineBlocks, conflictBlocks, parseConflictCopy } from '../../src/documents/conflicts.ts';

describe('parseConflictCopy', () => {
  it('reconoce una copia de conflicto y calcula el original', () => {
    assert.deepEqual(parseConflictCopy('Diario/Hoy (conflicto EQUIPO 2026-10-05 1432).md'), {
      path: 'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432).md',
      originalPath: 'Diario/Hoy.md',
      device: 'EQUIPO',
      stamp: '2026-10-05 1432',
    });
  });

  it('admite el sufijo de colisión', () => {
    assert.deepEqual(parseConflictCopy('Diario/Hoy (conflicto EQUIPO 2026-10-05 1432 2).md'), {
      path: 'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432 2).md',
      originalPath: 'Diario/Hoy.md',
      device: 'EQUIPO',
      stamp: '2026-10-05 1432',
    });
  });

  it('no reconoce nombres que no son copia de conflicto', () => {
    assert.equal(parseConflictCopy('Hoy.md'), null);
    assert.equal(parseConflictCopy('Diario/Hoy (copia).md'), null);
  });

  it('funciona en la raíz y sin extensión', () => {
    assert.deepEqual(parseConflictCopy('Hoy (conflicto iPhone 2026-01-02 0800)'), {
      path: 'Hoy (conflicto iPhone 2026-01-02 0800)',
      originalPath: 'Hoy',
      device: 'iPhone',
      stamp: '2026-01-02 0800',
    });
  });
});

describe('conflictBlocks', () => {
  it('separa líneas comunes y el tramo distinto', () => {
    assert.deepEqual(conflictBlocks('a\nb\nc', 'a\nX\nc'), [
      { kind: 'same', lines: ['a'] },
      { kind: 'differ', mine: ['b'], theirs: ['X'] },
      { kind: 'same', lines: ['c'] },
    ]);
  });

  it('agrupa líneas distintas consecutivas en un solo bloque differ', () => {
    assert.deepEqual(conflictBlocks('a\nb\nc\nd', 'a\nX\nY\nd'), [
      { kind: 'same', lines: ['a'] },
      { kind: 'differ', mine: ['b', 'c'], theirs: ['X', 'Y'] },
      { kind: 'same', lines: ['d'] },
    ]);
  });

  it('sin diferencias devuelve un único bloque same', () => {
    assert.deepEqual(conflictBlocks('a\nb', 'a\nb'), [{ kind: 'same', lines: ['a', 'b'] }]);
  });
});

describe('combineBlocks', () => {
  it('une con la elección de cada tramo differ', () => {
    const blocks = conflictBlocks('a\nb\nc', 'a\nX\nc');
    assert.equal(combineBlocks(blocks, ['theirs']), 'a\nX\nc');
    assert.equal(combineBlocks(blocks, ['mine']), 'a\nb\nc');
  });

  it('combina varios tramos differ en orden', () => {
    const blocks = conflictBlocks('a\nb\nc\nd', 'a\nX\nc\nY');
    assert.deepEqual(blocks, [
      { kind: 'same', lines: ['a'] },
      { kind: 'differ', mine: ['b'], theirs: ['X'] },
      { kind: 'same', lines: ['c'] },
      { kind: 'differ', mine: ['d'], theirs: ['Y'] },
    ]);
    assert.equal(combineBlocks(blocks, ['theirs', 'mine']), 'a\nX\nc\nd');
    assert.equal(combineBlocks(blocks, ['mine', 'theirs']), 'a\nb\nc\nY');
  });

  it('lanza si faltan elecciones', () => {
    const blocks = conflictBlocks('a\nb\nc', 'a\nX\nc');
    assert.throws(() => combineBlocks(blocks, []), /Faltan 1 elecciones/);
  });

  it('conserva el salto de línea final de mine', () => {
    const blocks = conflictBlocks('a\nb\n', 'a\nX\n');
    assert.equal(combineBlocks(blocks, ['theirs']), 'a\nX\n');
  });

  it('normaliza las líneas elegidas de theirs al CRLF de mine', () => {
    const blocks = conflictBlocks('a\r\nb\r\nc', 'a\nX\nc');
    assert.equal(combineBlocks(blocks, ['theirs']), 'a\r\nX\r\nc');
    assert.equal(combineBlocks(blocks, ['mine']), 'a\r\nb\r\nc');
  });
});
