// Criterios 24–28 del cambio v2.2 (mover tareas entre listas)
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
  // Deja que se registren los efectos (teclado global, fileChanged…).
  await act(async () => {});
  return fake;
}

const rowsIn = (listName: string): (string | null)[] =>
  [...screen.getByRole('listbox', { name: listName }).querySelectorAll('[data-task-id]')].map(
    (row) => row.textContent,
  );

const selectedText = (): string | null =>
  document.querySelector('.todo-row.is-selected')?.textContent ?? null;

/** `getBoundingClientRect` simulado, para decidir columna y posición. */
function mockBox(element: Element, left: number, top: number, width: number, height: number): void {
  element.getBoundingClientRect = () =>
    ({
      x: left,
      y: top,
      left,
      right: left + width,
      top,
      bottom: top + height,
      width,
      height,
      toJSON: () => ({}),
    }) as DOMRect;
}

function mockRect(element: Element, left: number, width: number): void {
  mockBox(element, left, 0, width, 400);
}

function mockBoardAndColumns(count = 2): void {
  const board = document.querySelector('.todo-board') as HTMLElement;
  mockRect(board, 0, 16 + count * 332 + 16);
  const columns = document.querySelectorAll('[data-list-id]');
  for (let index = 0; index < count; index += 1) mockRect(columns[index]!, 16 + index * 332, 320);
}

/** Rects de las filas de una lista, en orden de DOM, con los `top` indicados (alto 40). */
function mockRows(listName: string, tops: number[]): void {
  const rows = [
    ...screen.getByRole('listbox', { name: listName }).querySelectorAll<HTMLElement>('[data-task-id]'),
  ];
  rows.forEach((row, index) => mockBox(row, 16, tops[index]!, 320, 40));
}

/** Pulsa una fila, la arrastra a otra y suelta. */
function dragRow(source: Element, target: Element, y: number): void {
  fireEvent.pointerDown(source, { button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 10 });
  fireEvent.pointerMove(target, { buttons: 1, pointerId: 1, clientX: 400, clientY: y });
  fireEvent.pointerUp(target, { buttons: 0, pointerId: 1, clientX: 400, clientY: y });
}

test('criterio 24: Alt+Mayús+→ pasa la pendiente elegida al final de las pendientes de la vecina y se deshace', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true, shiftKey: true });

  assert.ok(await screen.findByText('A movida a «Trabajo», posición 2 de 2.'));
  assert.deepEqual(rowsIn('Casa'), ['B']);
  assert.deepEqual(rowsIn('Trabajo'), ['C', 'A']);
  assert.equal(selectedText(), 'A');
  await waitFor(() =>
    assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n- [ ] A\n'),
  );

  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => assert.deepEqual(rowsIn('Casa'), ['A', 'B']));
  assert.deepEqual(rowsIn('Trabajo'), ['C']);
});

test('criterio 24: en la última columna Alt+Mayús+→ no hace nada', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'C' }));

  fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true, shiftKey: true });
  await act(async () => {});

  assert.equal(fake.saveCalls.length, 0);
  assert.deepEqual(rowsIn('Trabajo'), ['C']);
});

test('criterio 24: en la primera columna Alt+Mayús+← no hace nada', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'A' }));

  fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true, shiftKey: true });
  await act(async () => {});

  assert.equal(fake.saveCalls.length, 0);
  assert.deepEqual(rowsIn('Casa'), ['A', 'B']);
});

test('criterio 25: una hecha con Alt+Mayús+← va al principio de las hechas de la anterior', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] P\n- [x] G\n\n## Trabajo\n\n- [ ] Q\n- [x] D\n');
  fireEvent.click(screen.getByRole('option', { name: 'D, hecha' }));
  fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true, shiftKey: true });

  assert.ok(await screen.findByText('D, hecha, movida a «Casa», posición 1 de 2.'));
  assert.deepEqual(rowsIn('Casa'), ['P', 'D', 'G']);
  assert.deepEqual(rowsIn('Trabajo'), ['Q']);
});

test('criterio 26: el menú de la fila mueve a la otra lista', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.contextMenu(screen.getByRole('option', { name: 'A' }), { clientX: 80, clientY: 60 });

  fireEvent.click(await screen.findByRole('menuitem', { name: /Mover a «Trabajo»/ }));

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['C', 'A']));
  assert.deepEqual(rowsIn('Casa'), ['B']);
  await waitFor(() =>
    assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n- [ ] A\n'),
  );
});

test('criterio 26: con tres listas el menú ofrece cada otra y mueve a la elegida', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n\n## Trabajo\n\n- [ ] C\n\n## Compras\n\n- [ ] D\n');
  fireEvent.contextMenu(screen.getByRole('option', { name: 'A' }), { clientX: 80, clientY: 60 });

  assert.ok(await screen.findByRole('menuitem', { name: /Mover a «Trabajo»/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Mover a «Compras»/ }));

  // Una pendiente va al final de las pendientes de la lista destino (§4.12).
  await waitFor(() => assert.deepEqual(rowsIn('Compras'), ['D', 'A']));
  assert.deepEqual(rowsIn('Casa'), []);
  assert.deepEqual(rowsIn('Trabajo'), ['C']);
  await waitFor(() => assert.match(fake.saveCalls.at(-1)!, /## Compras\n\n- \[ \] D\n- \[ \] A/));
});

test('criterio 26: Mayús+F10 abre el menú de la elegida', async () => {
  await renderMain(TWO_LISTS_MD);
  fireEvent.click(screen.getByRole('option', { name: 'A' }));

  fireEvent.keyDown(window, { key: 'F10', shiftKey: true });
  const menu = await screen.findByRole('menu');
  assert.ok(await screen.findByRole('menuitem', { name: /Mover a «Trabajo»/ }));

  fireEvent.keyDown(menu, { key: 'Escape' });
  await waitFor(() => assert.equal(screen.queryByRole('menu'), null));
});

test('criterio 26: con una sola lista «Mover a otra lista» está desactivado', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n');
  fireEvent.contextMenu(screen.getByRole('option', { name: 'A' }), { clientX: 10, clientY: 10 });

  const item = (await screen.findByRole('menuitem', { name: 'Mover a otra lista' })) as HTMLButtonElement;
  assert.equal(item.disabled, true);
});

test('criterio 27: arrastrar una fila a otra columna la mueve a la posición indicada', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n');
  mockBoardAndColumns();
  mockRows('Trabajo', [40]);
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });

  fireEvent.pointerDown(rowA, { button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 10 });
  fireEvent.pointerMove(rowC, { buttons: 1, pointerId: 1, clientX: 400, clientY: 20 }); // sobre C
  assert.ok(document.querySelector('.todo-column.is-drop-target'));
  fireEvent.pointerUp(rowC, { buttons: 0, pointerId: 1, clientX: 400, clientY: 20 });

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['A', 'C']));
  assert.deepEqual(rowsIn('Casa'), ['B']);
  await waitFor(() =>
    assert.equal(
      fake.saveCalls.at(-1),
      '# Tareas\n\n## Casa\n\n- [ ] B\n\n## Trabajo\n\n- [ ] A\n- [ ] C\n',
    ),
  );
});

test('criterio 27: Esc durante el arrastre no cambia nada', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n');
  mockBoardAndColumns();
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });

  fireEvent.pointerDown(rowA, { button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 10 });
  fireEvent.pointerMove(rowC, { buttons: 1, pointerId: 1, clientX: 400, clientY: 20 });
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.pointerUp(rowC, { buttons: 0, pointerId: 1, clientX: 400, clientY: 20 });
  await act(async () => {});

  assert.equal(fake.saveCalls.length, 0);
  assert.deepEqual(rowsIn('Casa'), ['A', 'B']);
  assert.deepEqual(rowsIn('Trabajo'), ['C']);
  assert.equal(document.querySelector('.todo-column.is-drop-target'), null);
});

test('criterio 27: soltar en su propia columna reordena como antes', async () => {
  const fake = await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n- [ ] C\n');
  mockBoardAndColumns(1);
  mockRows('Casa', [0, 40, 80]);
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });

  dragRow(rowA, rowC, 85); // por encima del centro de C

  await waitFor(() => assert.deepEqual(rowsIn('Casa'), ['B', 'A', 'C']));
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] B\n- [ ] A\n- [ ] C\n');
});

test('criterio 27: soltar por encima del centro de una fila inserta antes', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n\n## Trabajo\n\n- [ ] C1\n- [ ] C2\n- [x] D1\n');
  mockBoardAndColumns();
  mockRows('Trabajo', [40, 80, 120]);
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC1 = screen.getByRole('option', { name: 'C1' });

  dragRow(rowA, rowC1, 50); // C1 tiene el centro en 60

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['A', 'C1', 'C2', 'D1']));
});

test('criterio 27: soltar por debajo del centro de una fila inserta después', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n\n## Trabajo\n\n- [ ] C1\n- [ ] C2\n- [x] D1\n');
  mockBoardAndColumns();
  mockRows('Trabajo', [40, 80, 120]);
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC1 = screen.getByRole('option', { name: 'C1' });

  dragRow(rowA, rowC1, 70); // pasa C1 (centro 60) y queda sobre C2 (centro 100)

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['C1', 'A', 'C2', 'D1']));
});

test('criterio 27: soltar fuera de la sección la deja al final de las pendientes', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n\n## Trabajo\n\n- [ ] C1\n- [ ] C2\n- [x] D1\n');
  mockBoardAndColumns();
  mockRows('Trabajo', [40, 80, 120]);
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC1 = screen.getByRole('option', { name: 'C1' });

  dragRow(rowA, rowC1, 400); // por debajo de toda la sección de pendientes

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['C1', 'C2', 'A', 'D1']));
});

test('criterio 27: una hecha se suelta dentro de la sección de hechas', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [x] X\n\n## Trabajo\n\n- [ ] C\n- [x] D1\n- [x] D2\n');
  mockBoardAndColumns();
  mockRows('Trabajo', [40, 80, 120]); // C (0) · D1 (1) · D2 (2)
  const rowX = screen.getByRole('option', { name: 'X, hecha' });
  const rowD1 = screen.getByRole('option', { name: 'D1, hecha' });

  dragRow(rowX, rowD1, 70); // por encima del centro de D1 (100)

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['C', 'X', 'D1', 'D2']));
});

test('criterio 27: una hecha a una lista sin hechas pinta la cabecera provisional', async () => {
  await renderMain('# Tareas\n\n## Casa\n\n- [ ] A\n- [x] X\n\n## Trabajo\n\n- [ ] C\n');
  mockBoardAndColumns();
  const rowX = screen.getByRole('option', { name: 'X, hecha' });
  const rowC = screen.getByRole('option', { name: 'C' });

  fireEvent.pointerDown(rowX, { button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 10 });
  fireEvent.pointerMove(rowC, { buttons: 1, pointerId: 1, clientX: 400, clientY: 20 });
  assert.ok(document.querySelector('.todo-group-provisional'));
  assert.ok(document.querySelector('.todo-drop-line'));
  fireEvent.pointerUp(rowC, { buttons: 0, pointerId: 1, clientX: 400, clientY: 20 });

  await waitFor(() => assert.deepEqual(rowsIn('Trabajo'), ['C', 'X']));
  assert.ok(await screen.findByText('Hechas · 1'));
});

test('criterio 28: fileChanged durante un arrastre de fila espera a que termine', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  mockBoardAndColumns();
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });

  fireEvent.pointerDown(rowA, { button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 10 });
  fireEvent.pointerMove(rowC, { buttons: 1, pointerId: 1, clientX: 400, clientY: 20 });

  act(() => fake.emitFileChanged('# Tareas\n\n## Casa\n\n- [ ] Nuevo\n'));
  assert.deepEqual(rowsIn('Casa'), ['A', 'B']);
  assert.equal(screen.queryByText('Nuevo'), null);

  fireEvent.pointerUp(rowC, { buttons: 0, pointerId: 1, clientX: 400, clientY: 20 });
  assert.ok(await screen.findByText('Nuevo'));
});

test('criterio 28: fileChanged con el menú de fila abierto espera a que se cierre', async () => {
  const fake = await renderMain(TWO_LISTS_MD);
  fireEvent.contextMenu(screen.getByRole('option', { name: 'A' }), { clientX: 80, clientY: 60 });
  const menu = await screen.findByRole('menu');

  act(() => fake.emitFileChanged('# Tareas\n\n## Casa\n\n- [ ] Nuevo\n'));
  assert.deepEqual(rowsIn('Casa'), ['A', 'B']);
  assert.equal(screen.queryByText('Nuevo'), null);

  fireEvent.keyDown(menu, { key: 'Escape' });
  assert.ok(await screen.findByText('Nuevo'));
});
