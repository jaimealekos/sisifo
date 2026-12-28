// Importación de tareas en la interfaz: acceso en Ajustes y en la
// bienvenida, resumen previo, aplicar al final sin mezclar, deshacer y errores.

import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TodoList } from '@todo/core';
import { App } from '../src/App.tsx';
import { importResult, makeApi, state, TWO_LISTS_MD } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

function list(id: string, title: string, tasks: Array<[string, string]>): TodoList {
  return {
    id,
    title,
    tasks: tasks.map(([taskId, text], index) => ({
      id: taskId,
      text,
      done: false,
      urgent: index === 0 && text === 'Urgente',
    })),
  };
}

async function renderMain(markdown = TWO_LISTS_MD) {
  const fake = makeApi(state({ markdown }));
  window.todo = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Casa' });
  await act(async () => {});
  return fake;
}

async function openImportFromSettings(fake: ReturnType<typeof makeApi>) {
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Ajustes/ }));
  await screen.findByRole('dialog', { name: 'Ajustes' });
  fireEvent.click(screen.getByRole('button', { name: 'Importar tareas…' }));
  return fake;
}

test('Ajustes → «Importar tareas…» muestra el resumen previo y cancelar no cambia nada', async () => {
  const fake = await renderMain();
  const preview = importResult(
    [list('i1', 'Casa', [['t1', 'Nueva']]), list('i2', 'Compras', [['t2', 'Leche']])],
    { dates: 2, notes: 3 },
  );
  fake.setPickImport(preview);
  await openImportFromSettings(fake);

  const dialog = await screen.findByRole('dialog', { name: 'Importar tareas' });
  assert.equal(fake.pickImportCount, 1);
  assert.ok(screen.getByText('Listas: 2'));
  assert.ok(screen.getByText('Tareas: 2'));
  assert.ok(screen.getByText('Fechas descartadas: 2'));
  assert.ok(screen.getByText('Notas descartadas: 3'));
  assert.ok(dialog.textContent?.includes('no se modifican'));

  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Importar tareas' }), null));
  assert.equal(fake.saveCalls.length, 0);
});

test('confirmar añade las listas al final sin mezclarlas y «Deshacer» devuelve tareas.md a antes', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fake.setPickImport(
    importResult([
      list('i1', 'Casa', [['t1', 'Nueva']]),
      list('i2', 'Compras', [['t2', 'Leche']]),
    ]),
  );
  await openImportFromSettings(fake);
  await screen.findByRole('dialog', { name: 'Importar tareas' });
  fireEvent.click(screen.getByRole('button', { name: 'Importar' }));

  await waitFor(() =>
    assert.equal(
      fake.saveCalls.at(-1),
      '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n\n## Casa (2)\n\n- [ ] Nueva\n\n## Compras\n\n- [ ] Leche\n',
    ),
  );
  assert.ok((await screen.findAllByText('Tareas importadas.')).length >= 1);
  assert.ok(screen.getByRole('heading', { level: 2, name: 'Casa (2)' }));
  assert.ok(screen.getByRole('heading', { level: 2, name: 'Compras' }));

  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  await waitFor(() => assert.equal(fake.saveCalls.at(-1), TWO_LISTS_MD));
  await waitFor(() => assert.equal(screen.queryByRole('heading', { level: 2, name: 'Compras' }), null));
});

test('un fichero de otro formato muestra el error en la banda', async () => {
  const fake = await renderMain();
  fake.setPickImportError('No es un CSV de Todoist: se esperaba una cabecera con las columnas TYPE y CONTENT.');
  await openImportFromSettings(fake);

  assert.ok(await screen.findByText(/No es un CSV de Todoist/));
  assert.equal(fake.pickImportCount, 1);
  assert.equal(screen.queryByRole('dialog', { name: 'Importar tareas' }), null);
});

test('la bienvenida ofrece importar: elige carpeta y abre la importación al entrar', async () => {
  const fake = makeApi(state({ folder: null, markdown: null }));
  fake.setPickFolder(state({ markdown: '# Tareas\n\n- [ ] A\n' }));
  fake.setPickImport(importResult([list('i1', 'Compras', [['t1', 'Leche']])]));
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('Importar tareas de Todoist o Google Tasks'));
  fireEvent.click(screen.getByRole('button', { name: 'Importar tareas…' }));

  await waitFor(() => assert.equal(fake.pickFolderCount, 1));
  await waitFor(() => assert.equal(fake.pickImportCount, 1));
  assert.ok(await screen.findByRole('dialog', { name: 'Importar tareas' }));
  assert.ok(screen.getByText('Listas: 1'));
});

test('cancelar la carpeta en la bienvenida no abre la importación', async () => {
  const fake = makeApi(state({ folder: null, markdown: null }));
  window.todo = fake.api;
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Importar tareas…' }));
  await waitFor(() => assert.equal(fake.pickFolderCount, 1));
  await act(async () => {});
  assert.equal(fake.pickImportCount, 0);
  assert.ok(screen.getByText('Elegir una carpeta para las tareas'));
});
