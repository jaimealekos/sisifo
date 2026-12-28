import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextIndex } from '../../src/components/focus.ts';

test('nextIndex no es circular: en los extremos se queda', () => {
  assert.equal(nextIndex(0, 5, 'ArrowUp'), 0);
  assert.equal(nextIndex(4, 5, 'ArrowDown'), 4);
});

test('nextIndex mueve y salta a los extremos', () => {
  assert.equal(nextIndex(0, 5, 'ArrowDown'), 1);
  assert.equal(nextIndex(2, 5, 'ArrowUp'), 1);
  assert.equal(nextIndex(3, 5, 'Home'), 0);
  assert.equal(nextIndex(0, 5, 'End'), 4);
});

test('nextIndex con lista vacía devuelve 0', () => {
  assert.equal(nextIndex(0, 0, 'ArrowDown'), 0);
  assert.equal(nextIndex(0, 0, 'End'), 0);
});
