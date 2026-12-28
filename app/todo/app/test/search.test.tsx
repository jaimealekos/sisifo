// openResult de la búsqueda de Sísifo en To-do: selecciona la tarea y la deja a la vista; si ya
// no existe, avisa sin fallar.

import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state, TWO_LISTS_MD } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

async function renderMain() {
  const fake = makeApi(state({ markdown: TWO_LISTS_MD }));
  window.todo = fake.api;
  render(<App />);
  await screen.findAllByRole('listbox');
  await act(async () => {});
  return fake;
}

test('abrir un resultado selecciona la fila indicada y la deja a la vista', async () => {
  const fake = await renderMain();
  act(() => fake.emitOpenResult({ listTitle: 'Trabajo', text: 'C', done: false }));

  await waitFor(() =>
    assert.equal(document.querySelector('.todo-row.is-selected')?.textContent?.trim(), 'C'),
  );
  await waitFor(() => assert.equal(document.activeElement?.getAttribute('role'), 'listbox'));
});

test('un resultado borrado entre buscar y abrir avisa sin fallar', async () => {
  const fake = await renderMain();
  act(() => fake.emitOpenResult({ listTitle: 'Casa', text: 'Ya borrada', done: false }));

  assert.ok(await screen.findByText('La tarea «Ya borrada» ya no existe.'));
  assert.equal(document.querySelector('.todo-row.is-selected'), null);
});
