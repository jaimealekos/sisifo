// Pruebas de la bienvenida de Sísifo (primera vez).
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WelcomeScreen } from '../src/WelcomeScreen.tsx';
import type { FinishSetupSelection, SuiteOptions } from '../../src/suite-preload.ts';

afterEach(cleanup);

const APPS: ReadonlyArray<SuiteOptions['apps'][number]> = [
  { id: 'gmail', name: 'Correo', icon: 'mail', role: 'Correo web, una o varias cuentas', enabled: true, setupLabel: 'Cuentas…' },
  { id: 'memento', name: 'Memento', icon: 'calendar-days', role: 'Agenda', enabled: true, setupLabel: 'Añadir calendario…' },
  { id: 'codice', name: 'Codice', icon: 'notebook-pen', role: 'Notas', enabled: true, setupLabel: null },
  { id: 'todo', name: 'To-do', icon: 'list-checks', role: 'Lista de tareas', enabled: true, setupLabel: null },
];

function renderWelcome(over: Partial<Parameters<typeof WelcomeScreen>[0]> = {}) {
  const selections: FinishSetupSelection[] = [];
  const overlays: boolean[] = [];
  const actions: string[] = [];
  const result = render(
    <WelcomeScreen
      apps={APPS}
      colorScheme="dark"
      onColorSchemeChange={() => {}}
      onSubmit={(selection) => {
        selections.push(selection);
      }}
      onOverlay={(on) => overlays.push(on)}
      onWindowAction={(action) => actions.push(action)}
      {...over}
    />,
  );
  return { ...result, selections, overlays, actions };
}

test('WelcomeScreen: textos, cuatro apps marcadas y casilla de Windows desmarcada', () => {
  renderWelcome();
  assert.equal(screen.getByRole('heading', { name: 'Sísifo' }).textContent, 'Sísifo');
  assert.equal(
    screen.getByText('Elige qué quieres usar; podrás cambiarlo en Opciones.').textContent,
    'Elige qué quieres usar; podrás cambiarlo en Opciones.',
  );
  assert.equal(
    screen.getByText('Cada app te pedirá lo suyo la primera vez que la abras: tu cuenta, tu calendario o una carpeta.').textContent,
    'Cada app te pedirá lo suyo la primera vez que la abras: tu cuenta, tu calendario o una carpeta.',
  );
  for (const app of APPS) {
    const checkbox = screen.getByRole('checkbox', { name: new RegExp(app.name) }) as HTMLInputElement;
    assert.equal(checkbox.checked, true);
  }
  const windows = screen.getByRole('checkbox', { name: 'Abrir Sísifo con Windows' }) as HTMLInputElement;
  assert.equal(windows.checked, false);
});

test('WelcomeScreen: no deja empezar sin apps', () => {
  const { selections } = renderWelcome();
  const button = screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement;
  assert.equal(button.disabled, false);
  for (const app of APPS) {
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(app.name) }));
  }
  assert.equal(button.disabled, true);
  fireEvent.click(button);
  assert.deepEqual(selections, []);
});

test('WelcomeScreen: «Empezar» envía lo elegido una sola vez aunque se pulse dos veces', () => {
  const { selections } = renderWelcome();
  fireEvent.click(screen.getByRole('checkbox', { name: /Memento/ }));
  const windows = screen.getByRole('checkbox', { name: 'Abrir Sísifo con Windows' });
  fireEvent.click(windows);
  const button = screen.getByRole('button', { name: 'Empezar' });
  fireEvent.click(button);
  fireEvent.click(button);
  assert.deepEqual(selections, [{ apps: ['gmail', 'codice', 'todo'], startWithWindows: true }]);
});

test('WelcomeScreen: el tema se cambia al momento y en claro sale la nota', () => {
  const changes: string[] = [];
  const { rerender } = renderWelcome({ onColorSchemeChange: (value) => changes.push(value) });
  fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
  assert.deepEqual(changes, ['light']);
  rerender(
    <WelcomeScreen
      apps={APPS}
      colorScheme="light"
      onColorSchemeChange={(value) => changes.push(value)}
      onSubmit={() => {}}
      onOverlay={() => {}}
      onWindowAction={() => {}}
    />,
  );
  assert.equal(screen.getByText('El correo usa sus colores normales.').textContent, 'El correo usa sus colores normales.');
});

test('WelcomeScreen: si falla «Empezar», enseña el error y deja reintentar', async () => {
  let calls = 0;
  const { selections } = renderWelcome({
    onSubmit: async (selection) => {
      calls += 1;
      selections.push(selection);
      if (calls === 1) throw new Error('Fallo al guardar');
    },
  });
  const button = screen.getByRole('button', { name: 'Empezar' }) as HTMLButtonElement;
  fireEvent.click(button);
  const alert = await waitFor(() => screen.getByRole('alert'));
  assert.equal(alert.textContent, 'Fallo al guardar');
  await waitFor(() => assert.equal(button.disabled, false));
  fireEvent.click(button);
  await waitFor(() => assert.equal(calls, 2));
  assert.equal(selections.length, 2);
});

test('WelcomeScreen: el enlace «Probar con datos de ejemplo» avisa bajo «Empezar»', () => {
  let demos = 0;
  renderWelcome({ onDemo: () => (demos += 1) });
  const button = screen.getByRole('button', { name: 'Probar con datos de ejemplo' });
  fireEvent.click(button);
  assert.equal(demos, 1);
});

test('WelcomeScreen: ocupa la ventana con superpuesto, controles y zona de arrastre', () => {
  const { overlays, actions, unmount, container } = renderWelcome();
  assert.deepEqual(overlays, [true]);
  assert.ok(container.querySelector('.welcome-titlebar'));
  fireEvent.click(screen.getByRole('button', { name: 'Minimizar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  assert.deepEqual(actions, ['minimize', 'close']);
  unmount();
  assert.deepEqual(overlays, [true, false]);
});
