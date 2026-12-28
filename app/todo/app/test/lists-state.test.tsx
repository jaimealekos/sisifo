// Estado de varias listas: operaciones de tareas y de listas, guardado en serie, deshacer y
// recarga.
import './support/dom.ts';
import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useLists } from '../src/tasks/useLists.ts';
import { makeApi, state, TWO_LISTS_MD } from './support.ts';

afterEach(() => {
  cleanup();
  mock.timers.reset();
});

/** Dos listas con tareas; ids de tarea únicos en todo el tablero. */
function render(markdown: string) {
  const fake = makeApi(state({ markdown }));
  const view = renderHook(() => useLists(fake.api, markdown));
  return { fake, ...view };
}

/** Deja correr las microtareas del guardado en serie. */
const settle = (): Promise<void> => act(async () => {});

test('add añade a la lista indicada y guarda serializeLists', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const trabajo = result.current.lists[1]!.id;

  act(() => result.current.add(trabajo, 'D'));
  await settle();

  assert.deepEqual(result.current.lists[1]!.tasks.map((task) => task.text), ['C', 'D']);
  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A', 'B']);
  assert.equal(
    fake.saveCalls.at(-1),
    '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n- [ ] D\n',
  );
});

test('add con texto vacío no apila ni guarda', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  act(() => result.current.add(result.current.lists[0]!.id, '   '));
  await settle();

  assert.equal(fake.saveCalls.length, 0);
  assert.equal(result.current.lists[0]!.tasks.length, 2);
});

test('setDone marca con espera y reordena dentro de su lista', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { result, fake } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;
  const a = result.current.lists[0]!.tasks[0]!.id;

  act(() => result.current.setDone(a, true));
  await settle();

  // Marcada en su sitio: sigue la primera, ya hecha.
  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A', 'B']);
  assert.equal(result.current.lists[0]!.tasks[0]!.done, true);
  assert.match(fake.saveCalls.at(-1)!, /## Casa\n\n- \[x\] A\n- \[ \] B/);

  act(() => {
    mock.timers.tick(800);
  });
  await settle();

  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['B', 'A']);
  assert.equal(result.current.lists[0]!.tasks[1]!.done, true);
  assert.match(fake.saveCalls.at(-1)!, /## Casa\n\n- \[ \] B\n- \[x\] A/);
  assert.equal(result.current.lists[1]!.tasks[0]!.done, false);
  // El id de la lista no cambia.
  assert.equal(result.current.lists[0]!.id, casa);
});

test('setDone(false) devuelve la tarea al final de las pendientes', async () => {
  const { result } = render('# Tareas\n\n## Casa\n\n- [ ] A\n- [x] B\n');
  const b = result.current.lists[0]!.tasks[1]!.id;

  act(() => result.current.setDone(b, false));
  await settle();

  assert.deepEqual(
    result.current.lists[0]!.tasks.map((task) => [task.text, task.done]),
    [
      ['A', false],
      ['B', false],
    ],
  );
});

test('remove quita la tarea de su lista', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const b = result.current.lists[0]!.tasks[1]!.id;

  act(() => result.current.remove(b));
  await settle();

  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A']);
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] A\n\n## Trabajo\n\n- [ ] C\n');
});

test('removeDone quita solo las hechas de la lista indicada', async () => {
  const { result } = render('# Tareas\n\n## Casa\n\n- [ ] A\n- [x] B\n\n## Trabajo\n\n- [ ] C\n');

  act(() => result.current.removeDone(result.current.lists[0]!.id));
  await settle();

  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A']);
  assert.deepEqual(result.current.lists[1]!.tasks.map((task) => task.text), ['C']);
});

test('move reordena dentro de su lista', async () => {
  const { result } = render('# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n- [ ] C\n');
  const c = result.current.lists[0]!.tasks[2]!.id;

  act(() => result.current.move(c, 0));
  await settle();

  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['C', 'A', 'B']);
});

test('moveToList pasa la pendiente al final de las pendientes de otra lista y se deshace', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const a = result.current.lists[0]!.tasks[0]!.id;
  const trabajo = result.current.lists[1]!.id;
  const pendings = result.current.lists[1]!.tasks.filter((task) => !task.done).length;

  act(() => result.current.moveToList(a, trabajo, pendings));
  await settle();

  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['B']);
  assert.deepEqual(result.current.lists[1]!.tasks.map((task) => task.text), ['C', 'A']);
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n- [ ] A\n');

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A', 'B']);
  assert.deepEqual(result.current.lists[1]!.tasks.map((task) => task.text), ['C']);
});

test('moveToList de una hecha la deja al principio de las hechas', async () => {
  const { result } = render('# Tareas\n\n## Casa\n\n- [ ] P\n- [x] G\n\n## Trabajo\n\n- [ ] Q\n- [x] D\n');
  const d = result.current.lists[1]!.tasks.find((task) => task.text === 'D')!.id;
  const casa = result.current.lists[0]!.id;

  act(() => result.current.moveToList(d, casa, result.current.lists[0]!.tasks.filter((task) => !task.done).length));
  await settle();

  assert.deepEqual(
    result.current.lists[0]!.tasks.map((task) => [task.text, task.done]),
    [
      ['P', false],
      ['D', true],
      ['G', true],
    ],
  );
});

test('moveToList a la misma posición no guarda ni apila', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const a = result.current.lists[0]!.tasks[0]!.id;

  act(() => result.current.moveToList(a, result.current.lists[0]!.id, 0));
  await settle();

  assert.equal(fake.saveCalls.length, 0);
});

test('moveToList aplica antes la espera de «hecha» pendiente', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { result } = render(TWO_LISTS_MD);
  const a = result.current.lists[0]!.tasks[0]!.id;
  const trabajo = result.current.lists[1]!.id;

  act(() => result.current.setDone(a, true));
  await settle();
  const pendings = result.current.lists[1]!.tasks.filter((task) => !task.done).length;

  act(() => result.current.moveToList(a, trabajo, pendings));
  await settle();
  assert.deepEqual(
    result.current.lists[1]!.tasks.map((task) => [task.text, task.done]),
    [
      ['C', false],
      ['A', true],
    ],
  );

  // El temporizador de «hecha» se limpió: no vuelve a mover nada.
  act(() => {
    mock.timers.tick(800);
  });
  await settle();
  assert.deepEqual(result.current.lists[1]!.tasks.map((task) => task.text), ['C', 'A']);
});

test('addList devuelve el id de la lista nueva', async () => {
  const { result, fake } = render(TWO_LISTS_MD);

  let id = '';
  act(() => {
    id = result.current.addList('Compras');
  });
  await settle();

  const created = result.current.lists.at(-1)!;
  assert.equal(created.id, id);
  assert.equal(created.title, 'Compras');
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n\n## Trabajo\n\n- [ ] C\n\n## Compras\n');
});

test('addList con título vacío no crea nada y devuelve cadena vacía', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  let id = 'x';
  act(() => {
    id = result.current.addList('  ');
  });
  await settle();

  assert.equal(id, '');
  assert.equal(result.current.lists.length, 2);
  assert.equal(fake.saveCalls.length, 0);
});

test('renameList cambia el título sin mover la lista', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;

  act(() => result.current.renameList(casa, 'Hogar'));
  await settle();

  assert.equal(result.current.lists[0]!.title, 'Hogar');
  assert.match(fake.saveCalls.at(-1)!, /## Hogar\n/);
});

test('removeList quita la lista, nunca la última', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;

  act(() => result.current.removeList(casa));
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['Trabajo']);
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Trabajo\n\n- [ ] C\n');

  act(() => result.current.removeList(result.current.lists[0]!.id));
  await settle();
  assert.equal(result.current.lists.length, 1);
});

test('moveList reordena las columnas', async () => {
  const { result } = render(TWO_LISTS_MD);
  const trabajo = result.current.lists[1]!.id;

  act(() => result.current.moveList(trabajo, 0));
  await settle();

  assert.deepEqual(result.current.lists.map((list) => list.title), ['Trabajo', 'Casa']);
});

test('undo deshace addList', async () => {
  const { result } = render(TWO_LISTS_MD);
  act(() => {
    result.current.addList('Compras');
  });
  await settle();
  assert.equal(result.current.lists.length, 3);

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['Casa', 'Trabajo']);
});

test('undo deshace renameList', async () => {
  const { result } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;
  act(() => result.current.renameList(casa, 'Hogar'));
  await settle();

  act(() => result.current.undo());
  await settle();
  assert.equal(result.current.lists[0]!.title, 'Casa');
});

test('undo deshace removeList y la devuelve con sus tareas', async () => {
  const { result } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;
  act(() => result.current.removeList(casa));
  await settle();

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['Casa', 'Trabajo']);
  assert.deepEqual(result.current.lists[0]!.tasks.map((task) => task.text), ['A', 'B']);
});

test('undo deshace moveList', async () => {
  const { result } = render(TWO_LISTS_MD);
  act(() => result.current.moveList(result.current.lists[1]!.id, 0));
  await settle();

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['Casa', 'Trabajo']);
});

test('renameList con el mismo título no guarda ni apila', async () => {
  const { result, fake } = render(TWO_LISTS_MD);

  act(() => result.current.renameList(result.current.lists[0]!.id, 'Casa'));
  await settle();
  assert.equal(fake.saveCalls.length, 0);

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['Casa', 'Trabajo']);
});

test('undo limpia la espera de «hecha» y normaliza', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { result } = render(TWO_LISTS_MD);
  const a = result.current.lists[0]!.tasks[0]!.id;

  act(() => result.current.setDone(a, true));
  await settle();
  act(() => result.current.undo());
  await settle();

  assert.deepEqual(
    result.current.lists[0]!.tasks.map((task) => [task.text, task.done]),
    [
      ['A', false],
      ['B', false],
    ],
  );

  act(() => {
    mock.timers.tick(800);
  });
  await settle();
  // El temporizador se limpió en `undo`: nada se reordena después.
  assert.deepEqual(
    result.current.lists[0]!.tasks.map((task) => [task.text, task.done]),
    [
      ['A', false],
      ['B', false],
    ],
  );
});

test('saveError expone el mensaje y retry lo limpia', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  const casa = result.current.lists[0]!.id;
  fake.setSaveError('no se pudo escribir');

  act(() => result.current.add(casa, 'D'));
  await settle();
  assert.equal(result.current.saveError, 'no se pudo escribir');

  act(() => result.current.retry());
  await settle();
  assert.equal(result.current.saveError, null);
});

test('reload vacía la pila de deshacer', async () => {
  const { result, fake } = render(TWO_LISTS_MD);
  act(() => result.current.add(result.current.lists[0]!.id, 'D'));
  await settle();

  act(() => result.current.reload('# Tareas\n\n## X\n\n- [ ] Y\n'));
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['X']);

  act(() => result.current.undo());
  await settle();
  assert.deepEqual(result.current.lists.map((list) => list.title), ['X']);
  assert.equal(fake.saveCalls.at(-1), '# Tareas\n\n## Casa\n\n- [ ] A\n- [ ] B\n- [ ] D\n\n## Trabajo\n\n- [ ] C\n');
});
