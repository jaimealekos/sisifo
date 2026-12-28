import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { conflictCopyPath } from '../../src/merge/conflict.ts';

const DATE = new Date(2026, 9, 5, 14, 32);
const none = (): boolean => false;

describe('conflictCopyPath', () => {
  it('compone carpeta, nombre, dispositivo y fecha local', () => {
    assert.equal(
      conflictCopyPath('Diario/Hoy.md', 'EQUIPO', DATE, none),
      'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432).md',
    );
  });

  it('si la ruta está ocupada añade « 2»', () => {
    const taken = 'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432).md';
    assert.equal(
      conflictCopyPath('Diario/Hoy.md', 'EQUIPO', DATE, (p) => p === taken),
      'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432 2).md',
    );
  });

  it('si también está ocupada prueba « 3»', () => {
    const taken = new Set([
      'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432).md',
      'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432 2).md',
    ]);
    assert.equal(
      conflictCopyPath('Diario/Hoy.md', 'EQUIPO', DATE, (p) => taken.has(p)),
      'Diario/Hoy (conflicto EQUIPO 2026-10-05 1432 3).md',
    );
  });

  it('sin extensión no añade punto final', () => {
    assert.equal(
      conflictCopyPath('Nota', 'EQUIPO', DATE, none),
      'Nota (conflicto EQUIPO 2026-10-05 1432)',
    );
  });

  it('quita los caracteres no válidos del dispositivo', () => {
    assert.equal(
      conflictCopyPath('Diario/Hoy.md', 'iPhone: Usuario', DATE, none),
      'Diario/Hoy (conflicto iPhone Usuario 2026-10-05 1432).md',
    );
  });

  it('conserva la capitalización de la extensión original', () => {
    assert.equal(
      conflictCopyPath('B.TXT', 'EQUIPO', DATE, none),
      'B (conflicto EQUIPO 2026-10-05 1432).TXT',
    );
  });

  it('recorta el dispositivo a 32 caracteres', () => {
    const device = 'D'.repeat(40);
    assert.equal(
      conflictCopyPath('Hoy.md', device, DATE, none),
      `Hoy (conflicto ${'D'.repeat(32)} 2026-10-05 1432).md`,
    );
  });
});
