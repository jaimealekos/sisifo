// Criterio 7: Ctrl+Z deshace el último cambio de la sesión y el aviso de borrado ofrece
// «Deshacer».
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

async function renderMain(markdown: string) {
  const fake = makeApi(state({ markdown }));
  window.todo = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Tareas' });
  // Deja que se registren los efectos (el teclado global de la lista).
  await act(async () => {});
  return fake;
}

const order = (): string[] =>
  [...document.querySelectorAll('[data-task-id]')].map((row) => row.textContent ?? '');

test('Ctrl+Z deshace un añadido', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n');
  const input = screen.getByLabelText('Añadir tarea a «Tareas»') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'B' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.ok(await screen.findByText('B'));

  input.blur();
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

  await waitFor(() => assert.equal(screen.queryByText('B'), null));
  assert.equal(fake.saveCalls[fake.saveCalls.length - 1], '# Tareas\n\n## Tareas\n\n- [ ] A\n');
});

test('Ctrl+Z deshace una edición', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'F2' });

  const edit = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  fireEvent.change(edit, { target: { value: 'A2' } });
  fireEvent.keyDown(edit, { key: 'Enter' });
  assert.ok(await screen.findByText('A2'));

  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  assert.ok(await screen.findByText('A'));
});

test('Ctrl+Z deshace marcar hecha y urgente', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: ' ' });
  assert.equal(screen.getByRole('option', { name: 'A, hecha' }).getAttribute('aria-checked'), 'true');
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  assert.equal(screen.getByRole('option', { name: 'A' }).getAttribute('aria-checked'), 'false');

  // Al marcar hecha con teclado la selección pasó a B; se vuelve a A para probar la urgente.
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.keyDown(window, { key: 'u' });
  assert.ok(screen.getByRole('option', { name: 'A, urgente' }));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  assert.ok(screen.getByRole('option', { name: 'A' }));
});

test('Ctrl+Z sin nada que deshacer no anuncia «Cambio deshecho.»', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n');
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await act(async () => {});
  assert.equal(screen.queryByText('Cambio deshecho.'), null);
});

test('tras deshacer, una hecha retenida acaba en su sección', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' }); // A
  fireEvent.keyDown(window, { key: ' ' }); // A hecha (retenida), selección B
  fireEvent.keyDown(window, { key: 'u' }); // B urgente
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); // deshace la urgente

  await waitFor(() => assert.deepEqual(order(), ['B', 'A']));
  assert.ok(screen.getByRole('option', { name: 'A, hecha' }));
});

test('Ctrl+Z deshace un movimiento con Alt+↓', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: 'ArrowDown', altKey: true });
  assert.deepEqual(order(), ['B', 'A']);

  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  assert.deepEqual(order(), ['A', 'B']);
});
