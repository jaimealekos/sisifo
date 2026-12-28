import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SyncSummary } from '../../src/shell/AppState.ts';
import { syncIndicator } from '../../src/shell/sync-indicator.tsx';
import {
  PILL_FADE_MS,
  PILL_OK_MS,
  PILL_SLOW_CYCLE_MS,
  resumePillState,
  type ResumePillInput,
} from '../../src/shell/mobile/resume-pill-model.ts';

const idle: SyncSummary = { status: 'idle', pending: 0, failed: 0, blocked: [], lastCycleAt: null, progress: null };

function input(overrides: Partial<ResumePillInput> = {}): ResumePillInput {
  return { linked: true, sync: idle, conflicts: 0, resuming: false, slow: false, ok: false, ...overrides };
}

test('resume-pill-model: los tiempos del diseño', () => {
  assert.equal(PILL_SLOW_CYCLE_MS, 1500);
  assert.equal(PILL_OK_MS, 2500);
  assert.equal(PILL_FADE_MS, 300);
});

test('resume-pill-model: un vault solo local nunca muestra la píldora', () => {
  assert.equal(resumePillState(input({ linked: false, resuming: true })), null);
  assert.equal(resumePillState(input({ linked: false, sync: { ...idle, status: 'offline' } })), null);
});

test('resume-pill-model: reanudado y aún sin respuesta gira el anillo', () => {
  const state = resumePillState(input({ resuming: true }));
  assert.deepEqual(state, { kind: 'resuming', label: 'Poniéndose al día…', percent: 0, dismissible: false });
});

test('resume-pill-model: sincronizando con total muestra el porcentaje entero (suelo)', () => {
  const state = resumePillState(
    input({ resuming: true, sync: { ...idle, status: 'syncing', progress: { done: 21, total: 50 } } }),
  );
  assert.deepEqual(state, { kind: 'syncing', label: 'Sincronizando 42 %', percent: 42, dismissible: false });

  const third = resumePillState(
    input({ slow: true, sync: { ...idle, status: 'syncing', progress: { done: 1, total: 3 } } }),
  );
  assert.equal(third?.percent, 33);
  assert.equal(third?.label, 'Sincronizando 33 %');
});

test('resume-pill-model: sincronizando con progreso pero sin reanudación ni ciclo lento no la muestra', () => {
  assert.equal(
    resumePillState(input({ sync: { ...idle, status: 'syncing', progress: { done: 1, total: 2 } } })),
    null,
  );
});

test('resume-pill-model: fuera de reanudación, un ciclo corto sin total no la muestra', () => {
  assert.equal(resumePillState(input({ sync: { ...idle, status: 'syncing' } })), null);
});

test('resume-pill-model: un ciclo lento sin total la muestra girando', () => {
  const state = resumePillState(input({ sync: { ...idle, status: 'syncing' }, slow: true }));
  assert.equal(state?.kind, 'resuming');
});

test('resume-pill-model: tras asentarse muestra «Sincronizado»', () => {
  const state = resumePillState(input({ ok: true }));
  assert.deepEqual(state, { kind: 'synced', label: 'Sincronizado', percent: 100, dismissible: false });
});

test('resume-pill-model: sin conexión se queda y se puede descartar', () => {
  const state = resumePillState(input({ sync: { ...idle, status: 'offline' } }));
  assert.deepEqual(state, {
    kind: 'offline',
    label: 'Sin conexión · lo editado se guarda aquí',
    percent: 0,
    dismissible: true,
  });
});

test('resume-pill-model: error y borrados frenados usan el texto de syncIndicator', () => {
  const error: SyncSummary = { ...idle, status: 'error', pending: 2 };
  assert.equal(resumePillState(input({ sync: error }))?.label, syncIndicator(error, 0, true).label);

  const blocked: SyncSummary = { ...idle, status: 'blocked', blocked: ['a.md', 'b.md'] };
  assert.equal(resumePillState(input({ sync: blocked }))?.label, syncIndicator(blocked, 0, true).label);
});

test('resume-pill-model: el conflicto manda y usa su texto', () => {
  const state = resumePillState(input({ conflicts: 1 }));
  assert.equal(state?.kind, 'warning');
  assert.equal(state?.label, 'Conflicto en 1 nota');
});
