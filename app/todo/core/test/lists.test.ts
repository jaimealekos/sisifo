import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addList,
  listOfTask,
  moveList,
  moveTaskToList,
  removeList,
  renameList,
  updateList,
  type Task,
  type TodoList,
} from '../src/index.ts';
import { idGenerator, task } from './helpers.ts';

const list = (id: string, title: string, tasks: Task[] = []): TodoList => ({ id, title, tasks });

const titles = (lists: readonly TodoList[]): string[] => lists.map((l) => l.title);

describe('addList', () => {
  const base = [list('l1', 'Casa')];

  it('2c. añade una lista vacía al final con el título limpio', () => {
    const next = addList(base, '  Compras  ', idGenerator());
    assert.deepEqual(titles(next), ['Casa', 'Compras']);
    assert.deepEqual(next[1]?.tasks, []);
    assert.notEqual(next[1]?.id, '');
  });

  it('2c. título vacío devuelve copia sin cambios', () => {
    const next = addList(base, '  \n ', idGenerator());
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('renameList', () => {
  const base = [list('l1', 'Casa'), list('l2', 'Trabajo')];

  it('2c. cambia el título sin mover la lista', () => {
    const next = renameList(base, 'l2', '  Oficina ');
    assert.deepEqual(titles(next), ['Casa', 'Oficina']);
  });

  it('2c. título vacío, igual al actual o id desconocido devuelven copia', () => {
    const empty = renameList(base, 'l2', '   ');
    assert.deepEqual(empty, base);
    assert.notEqual(empty, base);
    const same = renameList(base, 'l2', 'Trabajo');
    assert.deepEqual(same, base);
    assert.notEqual(same, base);
    const unknown = renameList(base, 'nope', 'X');
    assert.deepEqual(unknown, base);
    assert.notEqual(unknown, base);
  });
});

describe('removeList', () => {
  const base = [
    list('l1', 'Casa', [task({ id: 't1', text: 'a' })]),
    list('l2', 'Trabajo'),
  ];

  it('2c. quita la lista y sus tareas', () => {
    assert.deepEqual(titles(removeList(base, 'l1')), ['Trabajo']);
  });

  it('2c. no quita la única lista', () => {
    const only = [list('l1', 'Casa')];
    const next = removeList(only, 'l1');
    assert.deepEqual(next, only);
    assert.notEqual(next, only);
  });

  it('2c. id desconocido devuelve copia sin cambios', () => {
    const next = removeList(base, 'nope');
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('moveList', () => {
  const base = [list('l1', 'A'), list('l2', 'B'), list('l3', 'C')];

  it('2c. mueve la lista al índice final', () => {
    assert.deepEqual(titles(moveList(base, 'l1', 2)), ['B', 'C', 'A']);
  });

  it('2c. recorta el índice y trata NaN como 0', () => {
    assert.deepEqual(titles(moveList(base, 'l3', 99)), ['A', 'B', 'C']);
    assert.deepEqual(titles(moveList(base, 'l3', Number.NaN)), ['C', 'A', 'B']);
  });

  it('2c. id desconocido devuelve copia sin cambios', () => {
    const next = moveList(base, 'nope', 0);
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('updateList', () => {
  const base = [
    list('l1', 'Casa', [task({ id: 't1', text: 'a' })]),
    list('l2', 'Trabajo', [task({ id: 't2', text: 'b' })]),
  ];

  it('2c. sustituye las tareas y las demás listas conservan su referencia', () => {
    const next = updateList(base, 'l1', (tasks) => [...tasks, task({ id: 't3', text: 'c' })]);
    assert.deepEqual(
      next[0]?.tasks.map((t) => t.text),
      ['a', 'c'],
    );
    assert.equal(next[1], base[1]);
  });

  it('2c. update recibe una copia de las tareas (no la de la lista)', () => {
    let received: Task[] | undefined;
    updateList(base, 'l1', (tasks) => {
      received = tasks;
      return tasks;
    });
    assert.notEqual(received, base[0]?.tasks);
    assert.deepEqual(received, base[0]?.tasks);
  });

  it('2c. id desconocido devuelve copia sin cambios', () => {
    const next = updateList(base, 'nope', (tasks) => tasks);
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('moveTaskToList', () => {
  const base = [
    list('l1', 'Casa', [task({ id: 't1', text: 'a' }), task({ id: 't2', text: 'b' })]),
    list('l2', 'Trabajo', [task({ id: 't3', text: 'c' })]),
    list('l3', 'Ocio', [task({ id: 't4', text: 'd' })]),
  ];

  const texts = (next: readonly TodoList[], id: string): string[] =>
    next.find((l) => l.id === id)!.tasks.map((t) => t.text);

  it('2d. quita la tarea de su lista y la inserta en la destino', () => {
    const next = moveTaskToList(base, 't1', 'l2', 1);
    assert.deepEqual(texts(next, 'l1'), ['b']);
    assert.deepEqual(texts(next, 'l2'), ['c', 'a']);
  });

  it('2d. recorta el índice al grupo de la tarea', () => {
    const lists = [
      list('l1', 'A', [task({ id: 't1', text: 'p', done: true })]),
      list('l2', 'B', [
        task({ id: 't2', text: 'p1' }),
        task({ id: 't3', text: 'h1', done: true }),
      ]),
    ];
    assert.deepEqual(texts(moveTaskToList(lists, 't1', 'l2', 99), 'l2'), ['p1', 'h1', 'p']);
    assert.deepEqual(
      texts(moveTaskToList(lists, 't1', 'l2', Number.NaN), 'l2'),
      ['p1', 'p', 'h1'],
    );
  });

  it('2d. una pendiente con NaN va al principio de las pendientes', () => {
    const lists = [
      list('l1', 'A', [task({ id: 't1', text: 'p' })]),
      list('l2', 'B', [task({ id: 't2', text: 'b' }), task({ id: 't3', text: 'c' })]),
    ];
    assert.deepEqual(texts(moveTaskToList(lists, 't1', 'l2', Number.NaN), 'l2'), ['p', 'b', 'c']);
  });

  it('2d. una pendiente a índice 99 queda la última de las pendientes', () => {
    const lists = [
      list('l1', 'A', [task({ id: 't1', text: 'p' })]),
      list('l2', 'B', [task({ id: 't2', text: 'b' }), task({ id: 't3', text: 'h', done: true })]),
    ];
    assert.deepEqual(texts(moveTaskToList(lists, 't1', 'l2', 99), 'l2'), ['b', 'p', 'h']);
  });

  it('2d. conserva id, text, done y urgent', () => {
    const lists = [
      list('l1', 'A', [task({ id: 't1', text: 'x', done: true, urgent: true })]),
      list('l2', 'B'),
    ];
    const moved = moveTaskToList(lists, 't1', 'l2', 0)[1]!.tasks[0]!;
    assert.deepEqual(moved, { id: 't1', text: 'x', done: true, urgent: true });
  });

  it('2d. en su propia lista equivale a moveTask', () => {
    const lists = [
      list('l1', 'A', [task({ id: 't1', text: 'a' }), task({ id: 't2', text: 'b' })]),
    ];
    assert.deepEqual(texts(moveTaskToList(lists, 't2', 'l1', 0), 'l1'), ['b', 'a']);
  });

  it('2d. tarea o lista destino desconocidas devuelven copia', () => {
    const noTask = moveTaskToList(base, 'nope', 'l2', 0);
    assert.deepEqual(noTask, base);
    assert.notEqual(noTask, base);
    const noList = moveTaskToList(base, 't1', 'nope', 0);
    assert.deepEqual(noList, base);
    assert.notEqual(noList, base);
  });

  it('2d. las listas no implicadas conservan su referencia', () => {
    const next = moveTaskToList(base, 't1', 'l2', 0);
    assert.equal(next[2], base[2]);
  });
});

describe('listOfTask', () => {
  const base = [
    list('l1', 'Casa', [task({ id: 't1' })]),
    list('l2', 'Trabajo', [task({ id: 't2' })]),
  ];

  it('2c. encuentra la lista que contiene la tarea', () => {
    assert.equal(listOfTask(base, 't2')?.id, 'l2');
  });

  it('2c. devuelve undefined si no está en ninguna lista', () => {
    assert.equal(listOfTask(base, 'nope'), undefined);
  });
});

describe('las operaciones de listas no mutan su entrada', () => {
  it('2c. ninguna operación muta listas ni tareas', () => {
    const base = [
      list('l1', 'Casa', [task({ id: 't1', text: 'a' })]),
      list('l2', 'Trabajo', [task({ id: 't2', text: 'b', done: true })]),
    ];
    const snapshot = structuredClone(base);
    addList(base, 'X', idGenerator());
    renameList(base, 'l1', 'Y');
    removeList(base, 'l1');
    moveList(base, 'l1', 1);
    updateList(base, 'l1', (tasks) => [...tasks, task({ id: 't9' })]);
    moveTaskToList(base, 't1', 'l2', 0);
    listOfTask(base, 't1');
    assert.deepEqual(base, snapshot);
  });
});
