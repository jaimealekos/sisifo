// Criterios 1 y 2: bienvenida sin carpeta y aviso de carpeta no encontrada
//.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

test('sin carpeta se ve la bienvenida y «Abrir» llama a pickFolder', async () => {
  const fake = makeApi(state({ folder: null, markdown: null }));
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('Elegir una carpeta para las tareas'));
  assert.ok(screen.getByRole('button', { name: 'Abrir' }));

  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  await waitFor(() => assert.equal(fake.pickFolderCount, 1));
  // Cancelar (null) no cambia nada.
  assert.ok(screen.getByText('Elegir una carpeta para las tareas'));
});

test('pickFolder con estado devuelto pasa a la lista', async () => {
  const fake = makeApi(state({ folder: null, markdown: null }));
  fake.setPickFolder(state({ markdown: '# Tareas\n\n- [ ] Comprar pan\n' }));
  window.todo = fake.api;
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));

  assert.ok(await screen.findByText('Comprar pan'));
  assert.ok(screen.getByRole('listbox', { name: 'Tareas' }));
});

test('folderError muestra el aviso de carpeta no encontrada', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  assert.ok(screen.getByText('Elegir una carpeta para las tareas'));
});

test('«Reintentar» vuelve a leer el estado y abre la lista si la carpeta ya está', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fake.setGetState(state({ markdown: '# Tareas\n\n- [ ] Comprar pan\n' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  assert.ok(await screen.findByText('Comprar pan'));
  assert.ok(screen.getByRole('listbox', { name: 'Tareas' }));
  assert.equal(fake.getStateCount, 2);
});

test('si la carpeta sigue sin estar, se queda la bienvenida y getState se llamó 2 veces', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  await waitFor(() => assert.equal(fake.getStateCount, 2));
  assert.ok(screen.getByText('No se encuentra la carpeta «D:\\Tareas».'));
  assert.ok(screen.getByText('Elegir una carpeta para las tareas'));
});

test('sin folderError no hay botón «Reintentar»', async () => {
  const fake = makeApi(state({ folder: null, markdown: null }));
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('Elegir una carpeta para las tareas'));
  assert.ok(screen.queryByRole('button', { name: 'Reintentar' }) === null, 'sin folderError no debe aparecer «Reintentar»');
});

test('si getState falla al reintentar, el error se ve en el aviso', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fake.setGetStateError('No se pudo volver a leer la carpeta.');
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  assert.ok(await screen.findByText('No se pudo volver a leer la carpeta.'));
  assert.ok(screen.getByText('Elegir una carpeta para las tareas'));
});

test('dos clics seguidos en «Reintentar» solo releen el estado una vez', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fake.holdGetState(true);
  const retry = screen.getByRole('button', { name: 'Reintentar' });
  fireEvent.click(retry);
  fireEvent.click(retry);

  assert.equal(fake.getStateCount, 2);
  fake.releaseGetState();
});

test('con el reintento en curso, «Abrir» está deshabilitado y no abre carpeta', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fake.holdGetState(true);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  const open = screen.getByRole('button', { name: 'Abrir' }) as HTMLButtonElement;
  assert.equal(open.disabled, true);
  fireEvent.click(open);
  assert.equal(fake.pickFolderCount, 0);
  fake.releaseGetState();
});

test('con el diálogo de carpeta en curso, «Reintentar» no relee el estado', async () => {
  const fake = makeApi(
    state({ folder: 'D:\\Tareas', folderError: 'No se encuentra la carpeta «D:\\Tareas».', markdown: null }),
  );
  window.todo = fake.api;
  render(<App />);

  assert.ok(await screen.findByText('No se encuentra la carpeta «D:\\Tareas».'));
  fake.holdPickFolder(true);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  assert.equal(fake.getStateCount, 1);
  fake.releasePickFolder();
});
