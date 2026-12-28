// Criterio 5 y teclado de la lista.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const selectedText = (): string | null =>
  document.querySelector('.todo-row.is-selected')?.textContent ?? null;

test('las flechas recorren la lista y cruzan a las hechas', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n- [x] C\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  assert.equal(selectedText(), 'A');
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  assert.equal(selectedText(), 'B');
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  assert.equal(selectedText(), 'C');
  fireEvent.keyDown(window, { key: 'End' });
  assert.equal(selectedText(), 'C');
  fireEvent.keyDown(window, { key: 'Home' });
  assert.equal(selectedText(), 'A');
});

test('Espacio marca hecha y U marca urgente', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: ' ' });
  assert.equal(screen.getByRole('option', { name: 'A, hecha' }).getAttribute('aria-checked'), 'true');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: 'u' });
  assert.ok(screen.getByRole('option', { name: 'B, urgente' }));
});

test('Alt+↓ mueve dentro de su sección y lo anuncia', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  fireEvent.keyDown(window, { key: 'ArrowDown', altKey: true });

  const rows = document.querySelectorAll('[data-task-id]');
  assert.deepEqual(
    [...rows].map((row) => row.textContent),
    ['B', 'A', 'C'],
  );
  assert.ok(screen.getByText('A, posición 2 de 3.'));
});

test('Ctrl+N enfoca «Añadir tarea» y Escape quita la selección', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n');

  const input = screen.getByLabelText('Añadir tarea a «Tareas»') as HTMLInputElement;
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  assert.equal(document.activeElement, input);
  input.blur();

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  assert.ok(document.querySelector('.todo-row.is-selected'));
  fireEvent.keyDown(window, { key: 'Escape' });
  assert.equal(document.querySelector('.todo-row.is-selected'), null);
});

test('al marcar hecha con Espacio la selección pasa a la fila que ocupa su lugar', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  fireEvent.keyDown(window, { key: 'ArrowDown' });
  assert.equal(selectedText(), 'A');
  fireEvent.keyDown(window, { key: ' ' });
  assert.equal(selectedText(), 'B');
});

test('U y Supr actúan con el foco en un botón de la fila', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  screen.getAllByRole('button', { name: 'Marcar urgente (U)' })[0]!.focus();
  fireEvent.keyDown(window, { key: 'u' });
  assert.ok(screen.getByRole('option', { name: 'A, urgente' }));

  screen.getAllByRole('button', { name: 'Borrar (Supr)' })[1]!.focus();
  fireEvent.keyDown(window, { key: 'Delete' });
  assert.equal(screen.queryByText('B'), null);
  assert.ok(screen.getByText('Borrada «B»'));
});

test('F2 actúa con el foco en un botón de la fila', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');

  screen.getAllByRole('button', { name: 'Marcar urgente (U)' })[1]!.focus();
  fireEvent.keyDown(window, { key: 'F2' });
  const input = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  assert.equal(input.value, 'B');
});
