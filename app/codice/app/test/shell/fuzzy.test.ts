import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyMatch } from '../../src/shell/fuzzy.ts';

test('fuzzyMatch: «dh» en «Diario/Hoy» coincide en las posiciones 0 y 7', () => {
  assert.deepEqual(fuzzyMatch('dh', 'Diario/Hoy')?.positions, [0, 7]);
});

test('fuzzyMatch: «xz» no coincide', () => {
  assert.equal(fuzzyMatch('xz', 'Diario/Hoy'), null);
});

test('fuzzyMatch: «diario» puntúa más en «Diario.md» que en «Mi diario largo.md»', () => {
  const short = fuzzyMatch('diario', 'Diario.md');
  const long = fuzzyMatch('diario', 'Mi diario largo.md');
  assert.ok(short !== null && long !== null);
  assert.ok(short.score > long.score, `${short.score} debería superar a ${long.score}`);
});

test('fuzzyMatch: ignora mayúsculas y acentos', () => {
  assert.deepEqual(fuzzyMatch('cafe', 'Café con leche')?.positions, [0, 1, 2, 3]);
});
