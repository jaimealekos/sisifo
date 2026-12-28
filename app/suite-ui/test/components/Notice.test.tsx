import '../support/dom.ts';
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NoticeHost, useNotices } from '../../src/components/index.ts';

type NotifyInput = Parameters<ReturnType<typeof useNotices>['notify']>[0];

// Temporizadores simulados de node:test: solo setTimeout, para que los avisos
// avancen sin esperar de verdad. `act` envuelve cada avance para que React pinte.
function installTimers() {
  mock.timers.enable({ apis: ['setTimeout'] });
}

function restoreTimers() {
  mock.timers.reset();
}

function advance(ms: number) {
  act(() => mock.timers.tick(ms));
}

let notify: (n: NotifyInput) => void = () => {};

function Probe() {
  notify = useNotices().notify;
  return null;
}

function renderHost() {
  render(
    <>
      <Probe />
      <NoticeHost />
    </>,
  );
}

function push(...inputs: NotifyInput[]) {
  act(() => {
    for (const input of inputs) notify(input);
  });
}

beforeEach(installTimers);

afterEach(() => {
  for (const button of screen.queryAllByLabelText('Cerrar aviso')) fireEvent.click(button);
  cleanup();
  restoreTimers();
});

const withTimeout = (name: string, fn: () => void) => test(name, { timeout: 15000 }, fn);

withTimeout('NoticeHost: como mucho 3 avisos visibles', () => {
  renderHost();
  push(
    { kind: 'info', message: 'uno' },
    { kind: 'info', message: 'dos' },
    { kind: 'info', message: 'tres' },
    { kind: 'info', message: 'cuatro' },
  );
  assert.equal(screen.getAllByRole('status').length, 3);
});

withTimeout('Notice: info se cierra a los 4 s', () => {
  renderHost();
  push({ kind: 'info', message: 'hola' });
  assert.ok(screen.getByText('hola'));
  advance(4000);
  assert.equal(screen.queryByText('hola'), null);
});

withTimeout('Notice: con acción dura 8 s', () => {
  renderHost();
  push({ kind: 'info', message: 'con acción', action: { label: 'Ver', onClick: () => {} } });
  advance(4000);
  assert.ok(screen.getByText('con acción'));
  advance(4000);
  assert.equal(screen.queryByText('con acción'), null);
});

withTimeout('Notice: los de error no se cierran solos', () => {
  renderHost();
  push({ kind: 'error', message: 'fallo' });
  advance(60000);
  assert.ok(screen.getByText('fallo'));
});

withTimeout('Notice: el puntero encima pausa el tiempo', () => {
  renderHost();
  push({ kind: 'info', message: 'pausa' });
  const notice = screen.getByText('pausa').closest('.notice')!;
  fireEvent.mouseEnter(notice);
  advance(4000);
  assert.ok(screen.getByText('pausa'));
  fireEvent.mouseLeave(notice);
  advance(4000);
  assert.equal(screen.queryByText('pausa'), null);
});

withTimeout('Notice: el temporizador no se reinicia con cada aviso nuevo', () => {
  renderHost();
  push({ kind: 'info', message: 'primero' });
  advance(3000);
  push({ kind: 'info', message: 'segundo' });
  advance(1000);
  assert.equal(screen.queryByText('primero'), null);
  assert.ok(screen.getByText('segundo'));
  advance(3000);
  assert.equal(screen.queryByText('segundo'), null);
});

withTimeout('Notice: onBlur solo despausa si el foco sale del aviso', () => {
  renderHost();
  push({ kind: 'info', message: 'foco', action: { label: 'Ver', onClick: () => {} } });
  const notice = screen.getByText('foco').closest('.notice') as HTMLElement;
  const action = notice.querySelector('.notice-action') as HTMLElement;
  const close = notice.querySelector('[aria-label="Cerrar aviso"]') as HTMLElement;
  fireEvent.focusIn(action);
  advance(4000);
  assert.ok(screen.getByText('foco'));
  fireEvent.focusOut(action, { relatedTarget: close });
  // El foco sigue dentro del aviso: pasados sus 8 s completos no debe cerrarse.
  advance(8000);
  assert.ok(screen.getByText('foco'));
  fireEvent.focusOut(action, { relatedTarget: null });
  // Con acción el aviso dura 8 s, que vuelven a contar al despausar.
  advance(8000);
  assert.equal(screen.queryByText('foco'), null);
});
