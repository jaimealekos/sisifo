// Pruebas del criterio de aceptación de la pantalla 3.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LockedScreen } from '../src/LockedScreen.tsx';
import type { RailAppState } from '../../src/suite-preload.ts';

afterEach(cleanup);

const APP: Pick<RailAppState, 'id' | 'name' | 'icon' | 'titlebarHeight'> = {
  id: 'codice',
  name: 'Codice',
  icon: 'notebook-pen',
  titlebarHeight: 44,
};

test('LockedScreen: explica el bloqueo y pide el take-over al pulsar', () => {
  const taken: string[] = [];
  render(<LockedScreen app={APP} onTakeOver={(id) => taken.push(id)} />);
  assert.ok(screen.getByText('Codice está abierta como app independiente'));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrarla y abrir aquí' }));
  assert.deepEqual(taken, ['codice']);
});

test('LockedScreen: el error real es role=alert y ofrece «Reintentar»', () => {
  const taken: string[] = [];
  render(
    <LockedScreen
      app={APP}
      status="error"
      error="La app no arrancó dentro de Sísifo en 10000 ms: puerto ocupado"
      onTakeOver={(id) => taken.push(id)}
    />,
  );
  const alert = screen.getByRole('alert');
  assert.match(alert.textContent ?? '', /Codice no ha arrancado/);
  assert.match(alert.textContent ?? '', /puerto ocupado/);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  assert.deepEqual(taken, ['codice']);
});

test('LockedScreen: en curso (opening) muestra «Abriendo…» y el botón ocupado', () => {
  const { container } = render(<LockedScreen app={APP} status="opening" onTakeOver={() => {}} />);
  assert.match(screen.getByText(/Abriendo Codice…/).textContent ?? '', /Abriendo Codice…/);
  assert.equal(container.querySelector('.btn')?.getAttribute('aria-busy'), 'true');
});

test('LockedScreen: los controles de ventana solo salen con su acción y no tabulan', () => {
  const actions: string[] = [];
  render(<LockedScreen app={APP} onTakeOver={() => {}} onWindowAction={(action) => actions.push(action)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  assert.deepEqual(actions, ['close']);
  assert.equal(screen.getByRole('button', { name: 'Minimizar' }).getAttribute('tabindex'), '-1');
});

test('LockedScreen: maximizado cambia «Maximizar» por «Restaurar»', () => {
  render(<LockedScreen app={APP} maximized onTakeOver={() => {}} onWindowAction={() => {}} />);
  assert.ok(screen.getByRole('button', { name: 'Restaurar' }));
  assert.equal(screen.queryByRole('button', { name: 'Maximizar' }), null);
});
