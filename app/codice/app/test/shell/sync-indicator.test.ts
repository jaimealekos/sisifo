import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncIndicator, syncIndicatorTitle } from '../../src/shell/sync-indicator.tsx';
import type { SyncSummary } from '../../src/shell/AppState.ts';

const idle: SyncSummary = { status: 'idle', pending: 0, failed: 0, blocked: [], lastCycleAt: null, progress: null };

test('syncIndicator: vault sin servidor dice «Solo en este equipo»', () => {
  assert.deepEqual(syncIndicator(idle, 0, false), { icon: 'hard-drive', tone: 'muted', label: 'Solo en este equipo' });
});

test('syncIndicator: vinculado y en reposo dice «Sincronizado» con cloud-check', () => {
  assert.deepEqual(syncIndicator(idle, 0, true), { icon: 'cloud-check', tone: 'success', label: 'Sincronizado' });
});

test('syncIndicator: sincronizando gira refresh-cw y cuenta los pendientes', () => {
  const state = syncIndicator({ ...idle, status: 'syncing', pending: 3 }, 0, true);
  assert.deepEqual(state, { icon: 'refresh-cw', tone: 'active', label: 'Sincronizando… 3' });
});

test('syncIndicator: sincronizando con progreso muestra el porcentaje', () => {
  const state = syncIndicator({ ...idle, status: 'syncing', pending: 3, progress: { done: 21, total: 50 } }, 0, true);
  assert.deepEqual(state, { icon: 'refresh-cw', tone: 'active', label: 'Sincronizando 42 %' });
});

test('syncIndicator: sin conexión o con error muestra cloud-off y los cambios pendientes', () => {
  for (const status of ['offline', 'error'] as const) {
    const state = syncIndicator({ ...idle, status, pending: 2 }, 0, true);
    assert.deepEqual(state, { icon: 'cloud-off', tone: 'muted', label: 'Sin conexión · 2 cambios pendientes' });
  }
});

test('syncIndicator: en reposo con fallos por fichero muestra triángulo naranja', () => {
  const state = syncIndicator({ ...idle, failed: 2 }, 0, true);
  assert.deepEqual(state, { icon: 'triangle-alert', tone: 'warning', label: 'Sincronizado · 2 con error' });
});

test('syncIndicatorTitle: última comprobación en relativo o sin ciclos', () => {
  const now = 1_000_000;
  assert.equal(syncIndicatorTitle(now - 12_000, now), 'Última comprobación: hace 12 s');
  assert.equal(syncIndicatorTitle(now - 3 * 60_000, now), 'Última comprobación: hace 3 min');
  assert.equal(syncIndicatorTitle(null, now), 'Última comprobación: todavía sin ciclos');
});

test('syncIndicator: el conflicto manda sobre los borrados frenados y sobre «solo local»', () => {
  const blocked = { ...idle, blocked: ['a.md', 'b.md'] };
  assert.equal(syncIndicator(blocked, 1, true).label, 'Conflicto en 1 nota');
  assert.equal(syncIndicator(idle, 2, false).label, 'Conflicto en 2 notas');
  assert.equal(syncIndicator(blocked, 0, true).label, 'Borrados frenados (2)');
});
