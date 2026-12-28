import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTask,
  cleanText,
  editTask,
  moveTask,
  removeDone,
  removeTask,
  setDone,
  setUrgent,
  type Task,
} from '../src/index.ts';
import { idGenerator, task } from './helpers.ts';

const texts = (tasks: readonly Task[]): string[] => tasks.map((t) => t.text);

describe('cleanText', () => {
  it('colapsa espacios, cambia saltos y tabuladores por espacio y recorta', () => {
    assert.equal(cleanText('  a   b  '), 'a b');
    assert.equal(cleanText('a\nb\tc'), 'a b c');
    assert.equal(cleanText('\r\n\t  '), '');
  });
});

describe('addTask', () => {
  const base = [
    task({ id: 'p1', text: 'p1' }),
    task({ id: 'p2', text: 'p2' }),
    task({ id: 'h1', text: 'h1', done: true }),
  ];

  it('7. la nueva pendiente va justo antes de la primera hecha', () => {
    const next = addTask(base, 'nueva', idGenerator());
    assert.deepEqual(texts(next), ['p1', 'p2', 'nueva', 'h1']);
    assert.equal(next[2]?.done, false);
    assert.equal(next[2]?.urgent, false);
  });

  it('7. texto limpio vacío no cambia la lista', () => {
    const next = addTask(base, '  \n ', idGenerator());
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });

  it('7. un texto que empieza por «! » la deja urgente y quita el prefijo', () => {
    const next = addTask(base, '! Llamar', idGenerator());
    assert.deepEqual(texts(next), ['p1', 'p2', 'Llamar', 'h1']);
    assert.equal(next[2]?.urgent, true);
  });
});

describe('editTask', () => {
  const base = [task({ id: 'p1', text: 'viejo' }), task({ id: 'h1', text: 'hecha', done: true })];

  it('cambia el texto sin mover la tarea', () => {
    assert.deepEqual(texts(editTask(base, 'p1', 'nuevo')), ['nuevo', 'hecha']);
  });

  it('un texto que empieza por «! » la deja urgente y quita el prefijo', () => {
    const next = editTask(base, 'p1', '! Llamar');
    assert.deepEqual(texts(next), ['Llamar', 'hecha']);
    assert.equal(next[0]?.urgent, true);
  });

  it('un texto normal sin «! » conserva la marca de urgente', () => {
    const urgent = [task({ id: 'p1', text: 'viejo', urgent: true })];
    const next = editTask(urgent, 'p1', 'nuevo');
    assert.equal(next[0]?.text, 'nuevo');
    assert.equal(next[0]?.urgent, true);
  });

  it('texto vacío o id desconocido devuelve copia sin cambios', () => {
    const empty = editTask(base, 'p1', '   ');
    assert.deepEqual(empty, base);
    assert.notEqual(empty, base);
    const unknown = editTask(base, 'nope', 'x');
    assert.deepEqual(unknown, base);
    assert.notEqual(unknown, base);
  });
});

describe('setDone', () => {
  const base = [
    task({ id: 'p1', text: 'p1' }),
    task({ id: 'p2', text: 'p2' }),
    task({ id: 'h1', text: 'h1', done: true }),
    task({ id: 'h2', text: 'h2', done: true }),
  ];

  it('8. true la lleva a la primera posición de las hechas', () => {
    assert.deepEqual(texts(setDone(base, 'p1', true)), ['p2', 'p1', 'h1', 'h2']);
  });

  it('8. false la lleva al final de las pendientes', () => {
    assert.deepEqual(texts(setDone(base, 'h2', false)), ['p1', 'p2', 'h2', 'h1']);
  });

  it('8. id desconocido o estado ya fijado devuelve copia sin cambios', () => {
    const unknown = setDone(base, 'nope', true);
    assert.deepEqual(unknown, base);
    assert.notEqual(unknown, base);
    const same = setDone(base, 'p1', false);
    assert.deepEqual(same, base);
    assert.notEqual(same, base);
  });
});

describe('setUrgent', () => {
  const base = [task({ id: 'p1', text: 'p1' }), task({ id: 'h1', text: 'h1', done: true })];

  it('cambia solo la marca y no mueve', () => {
    const next = setUrgent(base, 'p1', true);
    assert.deepEqual(texts(next), ['p1', 'h1']);
    assert.equal(next[0]?.urgent, true);
    assert.equal(next[1]?.urgent, false);
  });

  it('id desconocido devuelve copia sin cambios', () => {
    const next = setUrgent(base, 'nope', true);
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('removeTask', () => {
  const base = [task({ id: 'p1', text: 'p1' }), task({ id: 'h1', text: 'h1', done: true })];

  it('quita la tarea indicada', () => {
    assert.deepEqual(texts(removeTask(base, 'p1')), ['h1']);
  });

  it('id desconocido devuelve copia sin cambios', () => {
    const next = removeTask(base, 'nope');
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('moveTask', () => {
  const base = [
    task({ id: 'p1', text: 'p1' }),
    task({ id: 'p2', text: 'p2' }),
    task({ id: 'h1', text: 'h1', done: true }),
    task({ id: 'h2', text: 'h2', done: true }),
  ];

  it('9. recorta al grupo: una pendiente a índice 99 queda la última pendiente', () => {
    assert.deepEqual(texts(moveTask(base, 'p1', 99)), ['p2', 'p1', 'h1', 'h2']);
  });

  it('9. una hecha nunca pasa entre las pendientes', () => {
    assert.deepEqual(texts(moveTask(base, 'h1', 0)), ['p1', 'p2', 'h1', 'h2']);
  });

  it('9. NaN se trata como 0 y un negativo se recorta al inicio del grupo', () => {
    assert.deepEqual(texts(moveTask(base, 'p2', Number.NaN)), ['p2', 'p1', 'h1', 'h2']);
    assert.deepEqual(texts(moveTask(base, 'p2', -5)), ['p2', 'p1', 'h1', 'h2']);
    assert.deepEqual(texts(moveTask(base, 'h1', Number.NaN)), ['p1', 'p2', 'h1', 'h2']);
  });

  it('id desconocido devuelve copia sin cambios', () => {
    const next = moveTask(base, 'nope', 0);
    assert.deepEqual(next, base);
    assert.notEqual(next, base);
  });
});

describe('removeDone y ausencia de mutación', () => {
  it('11. removeDone deja solo las pendientes', () => {
    const base = [
      task({ id: 'p1', text: 'p1' }),
      task({ id: 'h1', text: 'h1', done: true }),
      task({ id: 'p2', text: 'p2' }),
      task({ id: 'h2', text: 'h2', done: true }),
    ];
    assert.deepEqual(texts(removeDone(base)), ['p1', 'p2']);
  });

  it('11. ninguna operación muta su entrada', () => {
    const base = [task({ id: 'p1', text: 'p1' }), task({ id: 'h1', text: 'h1', done: true })];
    const snapshot = structuredClone(base);
    addTask(base, 'x', idGenerator());
    editTask(base, 'p1', 'y');
    setDone(base, 'p1', true);
    setUrgent(base, 'p1', true);
    removeTask(base, 'p1');
    removeDone(base);
    moveTask(base, 'p1', 1);
    assert.deepEqual(base, snapshot);
  });
});
