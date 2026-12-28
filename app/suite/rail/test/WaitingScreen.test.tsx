// Pruebas de la pantalla de espera de carpetas de trabajo.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WaitingScreen, formatCountdown } from '../src/WaitingScreen.tsx';
import type { RailAppState } from '../../src/suite-preload.ts';

afterEach(cleanup);

const APP: Pick<RailAppState, 'id' | 'name' | 'icon' | 'titlebarHeight'> = {
  id: 'todo',
  name: 'To-do',
  icon: 'list-checks',
  titlebarHeight: 44,
};

test('formatCountdown: m:ss, redondeando hacia arriba y sin negativos', () => {
  assert.equal(formatCountdown(60_000), '1:00');
  assert.equal(formatCountdown(59_001), '1:00');
  assert.equal(formatCountdown(59_000), '0:59');
  assert.equal(formatCountdown(125_000), '2:05');
  assert.equal(formatCountdown(-5), '0:00');
});

test('WaitingScreen: muestra la carpeta y la cuenta atrás hasta el reintento', () => {
  render(
    <WaitingScreen
      app={APP}
      waiting={{ folders: ['Z:\\tareas'], retryAt: 100_000, checking: false }}
      onRetry={() => {}}
      onStartAnyway={() => {}}
      now={() => 40_000}
    />,
  );
  assert.ok(screen.getByText('To-do no puede leer su carpeta'));
  assert.ok(screen.getByText('Z:\\tareas'));
  assert.equal(screen.getByRole('status').textContent, 'Nuevo intento en 1:00');
});

test('WaitingScreen: «Reintentar ahora» y «Abrir igualmente» avisan con el id', () => {
  const retries: string[] = [];
  const anyway: string[] = [];
  render(
    <WaitingScreen
      app={APP}
      waiting={{ folders: ['Z:\\tareas'], retryAt: 100_000, checking: false }}
      onRetry={(id) => retries.push(id)}
      onStartAnyway={(id) => anyway.push(id)}
      now={() => 40_000}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar ahora' }));
  fireEvent.click(screen.getByRole('button', { name: 'Abrir igualmente' }));
  assert.deepEqual(retries, ['todo']);
  assert.deepEqual(anyway, ['todo']);
});

test('WaitingScreen: sin reintentos automáticos ofrece «Reintentar»', () => {
  render(
    <WaitingScreen
      app={APP}
      waiting={{ folders: ['Z:\\a', 'Z:\\b'], retryAt: null, checking: false }}
      onRetry={() => {}}
      onStartAnyway={() => {}}
    />,
  );
  assert.ok(screen.getByText('To-do no puede leer sus carpetas'));
  assert.equal(screen.getByRole('status').textContent, 'No quedan reintentos automáticos.');
  assert.ok(screen.getByRole('button', { name: 'Reintentar' }));
});

test('WaitingScreen: durante la comprobación lo dice y bloquea «Abrir igualmente»', () => {
  render(
    <WaitingScreen
      app={APP}
      waiting={{ folders: ['Z:\\tareas'], retryAt: 100_000, checking: true }}
      onRetry={() => {}}
      onStartAnyway={() => {}}
    />,
  );
  assert.equal(screen.getByRole('status').textContent, 'Comprobando…');
  assert.equal((screen.getByRole('button', { name: 'Abrir igualmente' }) as HTMLButtonElement).disabled, true);
});
