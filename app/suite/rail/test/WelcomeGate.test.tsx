// Pruebas de la carga de la bienvenida: errores visibles y reintentables.

import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WelcomeGate } from '../src/WelcomeGate.tsx';
import type { FinishSetupSelection, SisifoBridge, SuiteOptions } from '../../src/suite-preload.ts';

afterEach(cleanup);

const OPTIONS: SuiteOptions = {
  startWithWindows: true,
  colorScheme: 'dark',
  language: 'system',
  restartNeeded: false,
  globalShortcuts: {},
  shortcutStatus: {},
  apps: [
    { id: 'gmail', name: 'Correo', icon: 'mail', role: 'Correo web, una o varias cuentas', enabled: true, setupLabel: null },
    { id: 'memento', name: 'Memento', icon: 'calendar-days', role: 'Agenda', enabled: true, setupLabel: null },
  ],
  pin: { enabled: false, idleMinutes: 5 },
  openWith: false,
};

function fakeBridge(over: Partial<Pick<SisifoBridge, 'getOptions' | 'setOptions' | 'finishSetup'>> = {}) {
  return {
    getOptions: async () => OPTIONS,
    setOptions: async () => OPTIONS,
    finishSetup: async () => {},
    ...over,
  };
}

test('WelcomeGate: si falla getOptions enseña el error y «Reintentar» vuelve a cargar', async () => {
  let attempts = 0;
  const bridge = fakeBridge({
    getOptions: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('sin IPC');
      return OPTIONS;
    },
  });
  render(<WelcomeGate bridge={bridge} />);
  const alert = await waitFor(() => screen.getByRole('alert'));
  assert.equal(alert.textContent, 'No se pudieron cargar las opciones de Sísifo.');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => screen.getByRole('heading', { name: 'Sísifo' }));
  assert.equal(attempts, 2);
});

test('WelcomeGate: si falla finishSetup muestra el error y deja reintentar', async () => {
  const selections: FinishSetupSelection[] = [];
  let calls = 0;
  const bridge = fakeBridge({
    finishSetup: async (selection) => {
      calls += 1;
      selections.push(selection);
      if (calls === 1) throw new Error('No se pudo guardar');
    },
  });
  render(<WelcomeGate bridge={bridge} />);
  await waitFor(() => screen.getByRole('heading', { name: 'Sísifo' }));
  const button = screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement;
  fireEvent.click(button);
  const alert = await waitFor(() => screen.getByRole('alert'));
  assert.equal(alert.textContent, 'No se pudo guardar');
  await waitFor(() => assert.equal(button.disabled, false));
  fireEvent.click(button);
  await waitFor(() => assert.equal(calls, 2));
  assert.deepEqual(selections[1], { apps: ['gmail', 'memento'], startWithWindows: false });
});
