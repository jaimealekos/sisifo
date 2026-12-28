import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceProgress, syncPercent } from '../../src/shell/sync-progress.ts';

test('syncProgress: porcentaje entero; total 0 → 0', () => {
  assert.equal(syncPercent({ done: 21, total: 50 }), 42);
  assert.equal(syncPercent({ done: 1, total: 3 }), 33);
  assert.equal(syncPercent({ done: 0, total: 0 }), 0);
});

test('syncProgress: el porcentaje mostrado no retrocede si crece el total (10/10 → 10/15)', () => {
  const full = advanceProgress(null, { done: 10, total: 10 });
  assert.deepEqual(full, { done: 10, total: 10 });

  const kept = advanceProgress(full, { done: 10, total: 15 });
  assert.deepEqual(kept, { done: 10, total: 10 }, 'mientras dure el ciclo se mantiene el máximo');

  assert.deepEqual(advanceProgress(kept, { done: 15, total: 15 }), { done: 15, total: 15 });
});

test('syncProgress: sin progreso previo parte del valor nuevo', () => {
  assert.deepEqual(advanceProgress(null, { done: 1, total: 4 }), { done: 1, total: 4 });
});
