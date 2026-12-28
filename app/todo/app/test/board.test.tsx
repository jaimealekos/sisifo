// Criterios 14–23 del cambio v2.1 (varias listas en columnas)
//.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state, TWO_LISTS_MD } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

async function renderMain(markdown: string) {
  const fake = makeApi(state({ markdown }));
  window.todo = fake.api;
  render(<App />);
  await screen.findAllByRole('listbox');
  // Deja que se registren los efectos (teclado global, rueda del tablero, fileChanged).
  await act(async () => {});
  return fake;
}

const columnTitles = (): (string | null)[] =>
  [...document.querySelectorAll('.todo-col-title')].map((title) => title.textContent);

const selectedText = (): string | null =>
  document.querySelector('.todo-row.is-selected')?.textContent ?? null;

test('criterio 14: dos secciones se ven como columnas con sus títulos y tareas', async () => {
  await renderMain(TWO_LISTS_MD);

  assert.equal(screen.getByRole('heading', { level: 2, name: 'Casa' }).textContent, 'Casa');
  assert.equal(screen.getByRole('heading', { level: 2, name: 'Trabajo' }).textContent, 'Trabajo');
  assert.ok(screen.getByRole('listbox', { name: 'Casa' }));
  assert.ok(screen.getByRole('listbox', { name: 'Trabajo' }));
  assert.ok(screen.getByText('A'));
  assert.ok(screen.getByText('C'));
});

test('criterio 14: un tareas.md v2 sin secciones se ve como una columna «Tareas»', async () => {
  await renderMain('# Tareas\n\n- [ ] a\n');

  assert.ok(screen.getByRole('heading', { level: 2, name: 'Tareas' }));
  assert.ok(screen.getByRole('listbox', { name: 'Tareas' }));
});

test('criterio 15: «Añadir tarea» de la segunda columna guarda bajo su sección', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  const input = screen.getByLabelText('Añadir tarea a «Trabajo»');

  fireEvent.change(input, { target: { value: 'D' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  assert.ok(await screen.findByText('D'));
  await waitFor(() =>
    assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n- [ ] D\n'),
  );
});

test('criterio 16: «Nueva lista» crea al final, abre el título y Intro lo renombra', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');
  fireEvent.click(screen.getByRole('button', { name: 'Nueva lista' }));

  const input = (await screen.findByLabelText('Nombre de la lista')) as HTMLInputElement;
  assert.equal(input.value, 'Nueva lista');
  fireEvent.change(input, { target: { value: 'Compras' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Compras' }));
  await waitFor(() => assert.match(fake.saveCalls.at(-1)!, /## Compras\n/));
});

test('criterio 16: Esc deja «Nueva lista» y Ctrl+Mayús+N también crea', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');

  fireEvent.keyDown(window, { key: 'N', ctrlKey: true, shiftKey: true });
  const input = await screen.findByLabelText('Nombre de la lista');
  fireEvent.keyDown(input, { key: 'Escape' });
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Nueva lista' }));
});

test('criterio 16: el menú «Más opciones» también ofrece «Nueva lista»', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Nueva lista/ }));

  assert.ok(await screen.findByLabelText('Nombre de la lista'));
});

test('criterio 17: renombrar con doble clic, F2 y Esc; vacío no cambia', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');

  // Doble clic → Intro guarda.
  fireEvent.doubleClick(screen.getByRole('heading', { level: 2, name: 'Casa' }));
  const input = (await screen.findByLabelText('Nombre de la lista')) as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'Hogar' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Hogar' }));
  assert.equal(document.activeElement, screen.getByRole('heading', { level: 2, name: 'Hogar' }));
  await waitFor(() => assert.match(fake.saveCalls.at(-1)!, /## Hogar\n/));

  // F2 → Esc cancela.
  const heading = screen.getByRole('heading', { level: 2, name: 'Hogar' });
  heading.focus();
  fireEvent.keyDown(heading, { key: 'F2' });
  const second = (await screen.findByLabelText('Nombre de la lista')) as HTMLInputElement;
  fireEvent.change(second, { target: { value: 'Otro' } });
  fireEvent.keyDown(second, { key: 'Escape' });
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Hogar' }));
  assert.equal(document.activeElement, screen.getByRole('heading', { level: 2, name: 'Hogar' }));

  // Vacío no cambia.
  fireEvent.doubleClick(screen.getByRole('heading', { level: 2, name: 'Hogar' }));
  const third = (await screen.findByLabelText('Nombre de la lista')) as HTMLInputElement;
  fireEvent.change(third, { target: { value: '   ' } });
  fireEvent.keyDown(third, { key: 'Enter' });
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Hogar' }));
});

test('criterio 18: «Borrar lista» avisa y Deshacer la devuelve con sus tareas', async () => {
  await renderMain(TWO_LISTS_MD);

  fireEvent.click(screen.getByRole('button', { name: 'Opciones de la lista «Casa»' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Borrar lista' }));

  assert.equal(screen.queryByRole('heading', { level: 2, name: 'Casa' }), null);
  assert.ok(screen.getByText('Borrada la lista «Casa»'));

  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Casa' }));
  assert.ok(await screen.findByText('A'));
  assert.ok(await screen.findByText('B'));
});

test('criterio 18: con una sola lista «Borrar lista» está desactivado', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');

  fireEvent.click(screen.getByRole('button', { name: 'Opciones de la lista «Casa»' }));
  const item = (await screen.findByRole('menuitem', { name: 'Borrar lista' })) as HTMLButtonElement;
  assert.equal(item.disabled, true);
});

test('criterio 19: Alt+→ mueve la columna de la tarea elegida y lo anuncia', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });

  assert.ok(await screen.findByText('Casa, columna 2 de 2.'));
  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo', 'Casa']));
  await waitFor(() => assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Trabajo\n\n- [ ] C\n\n## Casa\n\n- [ ] A\n- [ ] B\n'));
});

test('criterio 19: arrastrar la cabecera tras otra columna reordena', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  const header = screen.getByRole('heading', { level: 2, name: 'Casa' }).closest('.todo-col-header')!;
  const target = screen.getByRole('heading', { level: 2, name: 'Trabajo' }).closest('[data-list-id]')!;

  fireEvent.pointerDown(header, { button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(target, { buttons: 1, pointerId: 1, clientX: 500, clientY: 0 });
  fireEvent.pointerUp(target, { buttons: 0, pointerId: 1, clientX: 500, clientY: 0 });

  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo', 'Casa']));
  await waitFor(() => assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Trabajo\n\n- [ ] C\n\n## Casa\n\n- [ ] A\n- [ ] B\n'));
});

test('criterio 20: ←/→ saltan las columnas vacías; ↑/↓ no salen de la columna', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n## Compras\n\n- [ ] C\n');

  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  assert.equal(selectedText(), 'A');

  fireEvent.keyDown(window, { key: 'ArrowRight' });
  assert.equal(selectedText(), 'C');

  fireEvent.keyDown(window, { key: 'ArrowUp' });
  fireEvent.keyDown(window, { key: 'ArrowUp' });
  assert.equal(selectedText(), 'C');
});

test('criterio 21: la rueda sobre el espacio libre mueve el tablero; dentro de una columna no', async () => {
  await renderMain(TWO_LISTS_MD);
  const board = document.querySelector('.todo-board') as HTMLElement;

  fireEvent.wheel(board, { deltaY: 100 });
  assert.equal(board.scrollLeft, 100);

  const column = document.querySelector('.todo-column') as HTMLElement;
  fireEvent.wheel(column, { deltaY: 100 });
  assert.equal(board.scrollLeft, 100);
});

test('criterio 22: Ctrl+Z deshace crear, renombrar, mover y borrar listas', async () => {
  await renderMain(TWO_LISTS_MD);

  // Crear.
  fireEvent.keyDown(window, { key: 'N', ctrlKey: true, shiftKey: true });
  fireEvent.keyDown(await screen.findByLabelText('Nombre de la lista'), { key: 'Escape' });
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.deepEqual(columnTitles(), ['Casa', 'Trabajo']));

  // Renombrar.
  fireEvent.doubleClick(screen.getByRole('heading', { level: 2, name: 'Casa' }));
  const rename = (await screen.findByLabelText('Nombre de la lista')) as HTMLInputElement;
  fireEvent.change(rename, { target: { value: 'Hogar' } });
  fireEvent.keyDown(rename, { key: 'Enter' });
  assert.ok(await screen.findByRole('heading', { level: 2, name: 'Hogar' }));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.deepEqual(columnTitles(), ['Casa', 'Trabajo']));

  // Mover.
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo', 'Casa']));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.deepEqual(columnTitles(), ['Casa', 'Trabajo']));

  // Borrar.
  fireEvent.click(screen.getByRole('button', { name: 'Opciones de la lista «Casa»' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Borrar lista' }));
  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo']));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.deepEqual(columnTitles(), ['Casa', 'Trabajo']));
});

test('criterio 23: fileChanged con otro orden reordena y conserva la selección por título y texto', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'B' }));

  act(() =>
    fake.emitFileChanged('# Tareas\n\n## Trabajo\n\n- [ ] C\n\n## Casa\n\n- [ ] A\n- [ ] B\n'),
  );

  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo', 'Casa']));
  await waitFor(() => assert.equal(selectedText(), 'B'));
});

test('criterio 23: fileChanged conserva scrollLeft del tablero y scrollTop de cada columna', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  const board = document.querySelector('.todo-board') as HTMLElement;
  const bodies = [...document.querySelectorAll<HTMLElement>('.todo-column-body')];
  board.scrollLeft = 120;
  bodies[0]!.scrollTop = 40;
  bodies[1]!.scrollTop = 12;

  act(() =>
    fake.emitFileChanged('# Tareas\n\n## Trabajo\n\n- [ ] C\n\n## Casa\n\n- [ ] A\n- [ ] B\n'),
  );
  await waitFor(() => assert.deepEqual(columnTitles(), ['Trabajo', 'Casa']));

  const boardAfter = document.querySelector('.todo-board') as HTMLElement;
  const bodiesAfter = [...document.querySelectorAll<HTMLElement>('.todo-column-body')];
  assert.equal(boardAfter.scrollLeft, 120);
  assert.equal(bodiesAfter[0]!.scrollTop, 40);
  assert.equal(bodiesAfter[1]!.scrollTop, 12);
});
