import '../support/dom.ts';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ShellProvider, type Shell, type SyncSummary } from '../../src/shell/AppState.ts';
import { ResumePill } from '../../src/shell/mobile/ResumePill.tsx';
import { PILL_FADE_MS, PILL_OK_MS, PILL_SLOW_CYCLE_MS } from '../../src/shell/mobile/resume-pill-model.ts';
import { testVaultRef } from '../support/memory-platform.ts';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => {
  cleanup();
  mock.timers.reset();
});

const idle: SyncSummary = { status: 'idle', pending: 0, failed: 0, blocked: [], lastCycleAt: null, progress: null };

interface ShellOptions {
  linked?: boolean;
  conflicts?: number;
  onOpenSync?: () => void;
  onOpenConflict?: () => void;
}

function makeShell(sync: SyncSummary, options: ShellOptions = {}): Shell {
  const linked = options.linked ?? true;
  const ref = linked ? { ...testVaultRef('v1', 'Apuntes'), remoteVaultId: 'Apuntes' } : testVaultRef('v1', 'Apuntes');
  return {
    sync,
    conflicts: Array.from({ length: options.conflicts ?? 0 }, () => ({}) as never),
    ref,
    openSyncView: options.onOpenSync ?? (() => {}),
    openConflict: options.onOpenConflict ?? (() => {}),
  } as unknown as Shell;
}

function show(shell: Shell) {
  return render(
    <ShellProvider value={shell}>
      <ResumePill />
    </ShellProvider>,
  );
}

function advance(ms: number) {
  act(() => mock.timers.tick(ms));
}

test('ResumePill: un vault solo local no muestra nada', () => {
  show(makeShell({ ...idle, status: 'offline' }, { linked: false }));
  assert.equal(screen.queryByRole('status') === null, true, 'no debería quedar la píldora de estado');
});

test('ResumePill: al reanudar gira, muestra el porcentaje, pasa a «Sincronizado» y se oculta', () => {
  const { rerender } = show(makeShell(idle));
  assert.ok(screen.getByText('Poniéndose al día…'));

  rerender(
    <ShellProvider value={makeShell({ ...idle, status: 'syncing', progress: { done: 21, total: 50 } })}>
      <ResumePill />
    </ShellProvider>,
  );
  assert.ok(screen.getByText('Sincronizando 42 %'));

  rerender(
    <ShellProvider value={makeShell(idle)}>
      <ResumePill />
    </ShellProvider>,
  );
  assert.ok(screen.getByText('Sincronizado'));

  advance(PILL_OK_MS + PILL_FADE_MS);
  assert.equal(screen.queryByRole('status') === null, true, 'no debería quedar la píldora de estado');
});

test('ResumePill: «Sin conexión» se descarta con un toque', () => {
  const { rerender } = show(makeShell(idle));
  rerender(
    <ShellProvider value={makeShell({ ...idle, status: 'offline' })}>
      <ResumePill />
    </ShellProvider>,
  );
  assert.ok(screen.getByText('Sin conexión · lo editado se guarda aquí'));

  fireEvent.click(screen.getByRole('status'));
  assert.equal(screen.queryByRole('status') === null, true, 'no debería quedar la píldora de estado');
});

test('ResumePill: al volver a primer plano vuelve a salir', () => {
  show(makeShell(idle));
  // Se asienta sin señales del ciclo: tras el umbral pasa a «Sincronizado» y se va.
  advance(PILL_SLOW_CYCLE_MS);
  assert.ok(screen.getByText('Sincronizado'));
  advance(PILL_OK_MS + PILL_FADE_MS);
  assert.equal(screen.queryByRole('status') === null, true, 'no debería quedar la píldora de estado');

  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.ok(screen.getByText('Poniéndose al día…'));
});

test('ResumePill: un ciclo lento sin total saca la píldora girando', () => {
  const { rerender } = show(makeShell(idle));
  // Se asienta y desaparece para partir de una situación sin reanudación.
  advance(PILL_SLOW_CYCLE_MS);
  advance(PILL_OK_MS + PILL_FADE_MS);
  assert.equal(screen.queryByRole('status') === null, true, 'no debería quedar la píldora de estado');

  rerender(
    <ShellProvider value={makeShell({ ...idle, status: 'syncing' })}>
      <ResumePill />
    </ShellProvider>,
  );
  assert.equal(screen.queryByRole('status') === null, true, 'un ciclo corto no debería mostrar aún la píldora');

  advance(PILL_SLOW_CYCLE_MS);
  assert.ok(screen.getByText('Poniéndose al día…'));
});

test('ResumePill: la línea de progreso aparece bajo la barra mientras hay progreso', () => {
  show(makeShell({ ...idle, status: 'syncing', progress: { done: 1, total: 4 } }));
  const line = document.querySelector<HTMLElement>('.mobile-sync-progress');
  assert.ok(line !== null);
  assert.equal(document.querySelector<HTMLElement>('.mobile-sync-progress-fill')?.style.width, '25%');
});

test('ResumePill: un toque abre la vista de sincronización y el conflicto abre el conflicto', () => {
  let syncOpened = 0;
  let conflictOpened = 0;
  const { rerender } = show(
    makeShell({ ...idle, status: 'syncing', progress: { done: 1, total: 2 } }, { onOpenSync: () => (syncOpened += 1) }),
  );
  fireEvent.click(screen.getByRole('status'));
  assert.equal(syncOpened, 1);

  rerender(
    <ShellProvider value={makeShell({ ...idle, status: 'error' }, { conflicts: 1, onOpenConflict: () => (conflictOpened += 1) })}>
      <ResumePill />
    </ShellProvider>,
  );
  fireEvent.click(screen.getByRole('status'));
  assert.equal(conflictOpened, 1);
});

test('ResumePill: en segundo plano cancela los temporizadores en curso', () => {
  try {
    show(makeShell(idle));
    advance(PILL_SLOW_CYCLE_MS);
    assert.ok(screen.getByText('Sincronizado'));

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    // Aunque pase el tiempo del desvanecido, estando oculta no se oculta la píldora.
    advance(PILL_OK_MS + PILL_FADE_MS);
    assert.ok(screen.getByText('Sincronizado'));
  } finally {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  }
});
