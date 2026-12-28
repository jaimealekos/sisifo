// Pruebas del aviso breve del proceso principal.
import './support/dom.ts';
import { afterEach, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Notice, NOTICE_DURATION_MS } from '../src/Notice.tsx';

afterEach(() => {
  cleanup();
  mock.timers.reset();
});

test('Notice: se ve abajo como role=status, mantiene el superpuesto y dura 6 s', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const overlays: boolean[] = [];
  render(<Notice message="Copia terminada" onOverlay={(on) => overlays.push(on)} />);
  assert.equal(screen.getByRole('status').textContent, 'Copia terminada');
  assert.ok(screen.getByRole('status').classList.contains('suite-notice'));
  assert.deepEqual(overlays, [true]);

  act(() => {
    mock.timers.tick(NOTICE_DURATION_MS);
  });
  assert.equal(screen.queryByRole('status'), null);
  assert.deepEqual(overlays, [true, false]);
});

test('Notice: sin mensaje no pinta nada ni activa el superpuesto', () => {
  const overlays: boolean[] = [];
  const { container } = render(<Notice message={null} onOverlay={(on) => overlays.push(on)} />);
  assert.equal(container.innerHTML, '');
  assert.deepEqual(overlays, []);
});

test('Notice: el primer clic lo cierra y devuelve la app', () => {
  const overlays: boolean[] = [];
  let done = 0;
  render(<Notice message="Copia terminada" onOverlay={(on) => overlays.push(on)} onDone={() => (done += 1)} />);
  fireEvent.mouseDown(document.body);
  assert.equal(screen.queryByRole('status'), null);
  assert.deepEqual(overlays, [true, false]);
  assert.equal(done, 1);
});
