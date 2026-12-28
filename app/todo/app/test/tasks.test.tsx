// Criterios 3–11: campo, casilla, urgentes, edición, borrado, errores, cambios externos y
// arrastre.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { makeApi, state } from './support.ts';
import type { TodoState } from '../src/platform.ts';

afterEach(() => {
  cleanup();
  delete window.todo;
});

async function renderMain(markdown: string, partial: Partial<TodoState> = {}) {
  const fake = makeApi(state({ markdown, ...partial }));
  window.todo = fake.api;
  render(<App />);
  await screen.findByRole('listbox', { name: 'Tareas' });
  // Deja que se registren los efectos (el teclado global de la lista).
  await act(async () => {});
  return fake;
}

test('Intro añade al final de las pendientes y guarda el Markdown', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] Comprar pan\n');
  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: 'Llamar a mamá' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  assert.ok(await screen.findByText('Llamar a mamá'));
  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [ ] Comprar pan\n- [ ] Llamar a mamá\n');
  assert.equal((input as HTMLInputElement).value, '');
});

test('Intro vacío no guarda nada', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] Comprar pan\n');
  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: '   ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await act(async () => {});
  assert.equal(fake.saveCalls.length, 0);
});

test('clic en la casilla marca hecha y desmarcar la devuelve a pendiente', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] Primera\n- [ ] Segunda\n');
  const check = document.querySelectorAll('.todo-check')[0] as HTMLButtonElement;
  check.click();
  assert.match(fake.saveCalls[0]!, /- \[x\] Primera/);
  await act(async () => {});
  assert.equal(document.querySelector('[data-task-id]')?.className.includes('is-done'), true);
  assert.deepEqual(
    [...document.querySelectorAll('[data-task-id]')].map((row) => row.textContent),
    ['Primera', 'Segunda'],
  );

  const doneCheck = document.querySelectorAll('.todo-check')[0] as HTMLButtonElement;
  doneCheck.click();
  await act(async () => {});
  assert.match(fake.saveCalls[1]!, /- \[ \] Primera/);
  assert.equal(fake.saveCalls[1]!.includes('- [x] Primera'), false);
});

test('el botón urgente marca la tarea sin moverla y usa el Markdown esperado', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getAllByRole('button', { name: 'Marcar urgente (U)' })[0]!);

  const row = screen.getByRole('option', { name: 'A, urgente' });
  assert.ok(row.className.includes('is-urgent'));
  assert.ok(screen.getByRole('button', { name: 'Quitar urgente (U)' }));
  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [ ] ! A\n- [ ] B\n');
});

test('F2 edita en línea: Intro guarda, Esc cancela y vacío no cambia', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'F2' });

  const input = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  assert.equal(input.value, 'A');
  fireEvent.change(input, { target: { value: 'A cambiada' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.ok(await screen.findByText('A cambiada'));
  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [ ] A cambiada\n');

  // Esc cancela.
  fireEvent.click(screen.getByRole('option', { name: 'A cambiada' }));
  fireEvent.keyDown(window, { key: 'F2' });
  const second = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  fireEvent.change(second, { target: { value: 'otra cosa' } });
  fireEvent.keyDown(second, { key: 'Escape' });
  assert.ok(await screen.findByText('A cambiada'));
  assert.equal(fake.saveCalls.length, 1);

  // Vacío no cambia.
  fireEvent.click(screen.getByRole('option', { name: 'A cambiada' }));
  fireEvent.doubleClick(screen.getByText('A cambiada'));
  const third = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  fireEvent.change(third, { target: { value: '   ' } });
  fireEvent.keyDown(third, { key: 'Enter' });
  assert.ok(await screen.findByText('A cambiada'));
  assert.equal(fake.saveCalls.length, 1);
});

test('Supr borra, muestra «Borrada …» y Deshacer la devuelve a su sitio', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'Delete' });

  assert.equal(screen.queryByText('A'), null);
  assert.ok(screen.getByText('Borrada «A»'));
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  assert.ok(await screen.findByText('A'));
});

test('el botón borrar de la fila quita la tarea', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getAllByRole('button', { name: 'Borrar (Supr)' })[0]!);
  assert.equal(screen.queryByText('A'), null);
  assert.ok(screen.getByText('Borrada «A»'));
});

test('«Borrar hechas» las quita todas con aviso y Deshacer las devuelve', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [x] B\n- [x] C\n');
  assert.ok(await screen.findByText('Hechas · 2'));
  fireEvent.click(screen.getByRole('button', { name: 'Borrar hechas' }));

  assert.ok(screen.getByText('2 tareas borradas'));
  assert.equal(screen.queryByText('B'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  assert.ok(await screen.findByText('B'));
  assert.ok(await screen.findByText('Hechas · 2'));
});

test('saveTasks que rechaza muestra el error y Reintentar lo quita', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n');
  fake.setSaveError('No se pudo guardar «D:\\Tareas\\tareas.md»: acceso denegado.');

  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: 'B' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.ok(await screen.findByText('No se pudo guardar «D:\\Tareas\\tareas.md»: acceso denegado.'));

  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await act(async () => {});
  assert.equal(screen.queryByText(/No se pudo guardar/), null);
  assert.equal(fake.saveCalls.length, 2);
});

test('fileChanged recarga la lista en silencio', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n');
  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] Zeta\n'));
  assert.ok(await screen.findByText('Zeta'));
  assert.equal(screen.queryByText('A'), null);
});

test('arrastrar hacia abajo inserta en el hueco de la fila bajo el puntero', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n');
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });
  // Geometría de filas simulada (A 0–40, B 40–80, C 80–120); el puntero cae en C, media alta.
  const heights: [Element, number][] = [
    [rowA, 0],
    [screen.getByRole('option', { name: 'B' }), 40],
    [rowC, 80],
  ];
  for (const [row, top] of heights) {
    row.getBoundingClientRect = () =>
      ({
        x: 0,
        y: top,
        left: 0,
        right: 320,
        top,
        bottom: top + 40,
        width: 320,
        height: 40,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  fireEvent.pointerDown(rowA, { button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(rowC, { buttons: 1, pointerId: 1, clientX: 0, clientY: 85 });
  fireEvent.pointerUp(rowC, { buttons: 0, pointerId: 1, clientX: 0, clientY: 85 });

  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [ ] B\n- [ ] A\n- [ ] C\n');
});

test('arrastrar hacia arriba inserta antes de la fila bajo el puntero', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n');
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowC = screen.getByRole('option', { name: 'C' });

  fireEvent.pointerDown(rowC, { button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(rowA, { buttons: 1, pointerId: 1, clientX: 0, clientY: -40 });
  fireEvent.pointerUp(rowA, { buttons: 0, pointerId: 1, clientX: 0, clientY: -40 });

  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [ ] C\n- [ ] A\n- [ ] B\n');
});

test('soltar el botón durante el arrastre cancela sin mover ni dejar fantasma', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  const rowA = screen.getByRole('option', { name: 'A' });
  const rowB = screen.getByRole('option', { name: 'B' });

  fireEvent.pointerDown(rowA, { button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(rowB, { buttons: 1, pointerId: 1, clientX: 0, clientY: 20 });
  assert.ok(document.querySelector('.todo-row.is-drop-target'));

  // El puntero se suelta fuera de la lista: llega otro movimiento sin botón pulsado.
  fireEvent.pointerMove(rowB, { buttons: 0, pointerId: 1, clientX: 0, clientY: 60 });
  fireEvent.pointerUp(rowB, { buttons: 0, pointerId: 1, clientX: 0, clientY: 60 });

  await act(async () => {});
  assert.equal(fake.saveCalls.length, 0);
  assert.equal(document.querySelector('.todo-row.is-drop-target'), null);
});

test('al cumplirse la espera, la hecha baja a «Hechas» y se guarda el orden nuevo', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(document.querySelectorAll('.todo-check')[0]!);
  await waitFor(() => assert.equal(fake.saveCalls.length, 1));
  assert.equal(fake.saveCalls[0], '# Tareas\n\n## Tareas\n\n- [x] A\n- [ ] B\n');

  await new Promise((resolve) => setTimeout(resolve, 900));
  await waitFor(() => assert.ok(screen.getByText('Hechas · 1')));
  assert.equal(fake.saveCalls.length, 2);
  assert.equal(fake.saveCalls[1], '# Tareas\n\n## Tareas\n\n- [ ] B\n- [x] A\n');
});

test('marcar, desmarcar y volver a marcar solo deja un temporizador de «hecha»', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  const checkboxIn = (name: string) =>
    screen.getByRole('option', { name }).querySelector('.todo-check') as HTMLButtonElement;

  fireEvent.click(checkboxIn('A'));
  await act(async () => {});
  fireEvent.click(checkboxIn('A, hecha'));
  await act(async () => {});
  fireEvent.click(checkboxIn('A'));
  await act(async () => {});
  const savesBefore = fake.saveCalls.length;

  await new Promise((resolve) => setTimeout(resolve, 900));
  await waitFor(() => assert.ok(screen.getByText('Hechas · 1')));
  assert.equal(fake.saveCalls.length, savesBefore + 1);
});

test('los guardados se encadenan y solo el último decide el aviso de error', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n');
  fake.holdSaves(true);

  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: 'B' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.change(input, { target: { value: 'C' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  await act(async () => {});
  assert.equal(fake.saveCalls.length, 1); // el segundo espera al primero
  assert.equal(fake.heldSaveCount(), 1);

  fake.releaseSave('fallo del primero'); // el primero falla
  await act(async () => {});
  assert.equal(fake.saveCalls.length, 2);
  assert.equal(fake.saveCalls[1], '# Tareas\n\n## Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n');

  fake.releaseSave(); // el último acaba bien
  await act(async () => {});
  assert.equal(screen.queryByText(/fallo del primero/), null);
});

test('fileChanged conserva la selección por texto y la quita si desaparece', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'B' }));

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n'));
  await waitFor(() =>
    assert.equal(document.querySelector('.todo-row.is-selected')?.textContent, 'B'),
  );

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] A\n'));
  await waitFor(() => assert.equal(document.querySelector('.todo-row.is-selected'), null));
});

test('fileChanged cierra el aviso de borrado', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'Delete' });
  assert.ok(screen.getByText('Borrada «A»'));

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] B\n'));
  assert.equal(screen.queryByText('Borrada «A»'), null);
});

test('cualquier cambio posterior cierra el aviso de borrado', async () => {
  await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'Delete' });
  assert.ok(screen.getByText('Borrada «A»'));

  const input = screen.getByLabelText('Añadir tarea a «Tareas»');
  fireEvent.change(input, { target: { value: 'C' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  assert.equal(screen.queryByText('Borrada «A»'), null);
});

test('con recarga pendiente, guardar la edición la reaplica sobre el contenido nuevo', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'F2' });
  const input = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'A editada' } });

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] A\n- [ ] B\n- [ ] C\n'));
  fireEvent.keyDown(input, { key: 'Enter' });

  assert.ok(await screen.findByText('A editada'));
  assert.ok(await screen.findByText('C'));
  await waitFor(() =>
    assert.equal(
      fake.saveCalls[fake.saveCalls.length - 1],
      '# Tareas\n\n## Tareas\n\n- [ ] A editada\n- [ ] B\n- [ ] C\n',
    ),
  );
});

test('si la tarea editada ya no existe, la edición se descarta con aviso', async () => {
  const fake = await renderMain('# Tareas\n\n- [ ] A\n- [ ] B\n');
  fireEvent.click(screen.getByRole('option', { name: 'A' }));
  fireEvent.keyDown(window, { key: 'F2' });
  const input = (await screen.findByLabelText('Editar tarea')) as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'A editada' } });

  act(() => fake.emitFileChanged('# Tareas\n\n- [ ] Z\n'));
  fireEvent.keyDown(input, { key: 'Enter' });

  assert.ok(await screen.findByText('Z'));
  assert.equal(screen.queryByText('A editada'), null);
  assert.equal(screen.queryByText('A'), null);
  assert.ok(screen.getByText('A, la tarea ya no existe; edición descartada.'));
});
