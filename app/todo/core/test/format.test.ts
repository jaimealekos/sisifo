import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLists, serializeLists, type TodoList } from '../src/index.ts';
import { idGenerator } from './helpers.ts';

const EXAMPLE =
  '# Tareas\n\n## Casa\n\n- [ ] ! Llamar al gestor\n- [ ] Comprar pilas\n- [x] Pagar el IBI\n\n## Trabajo\n\n## Compras\n\n- [ ] Leche\n';

/** Títulos y, por tarea, [texto, hecha, urgente]. */
const shape = (lists: readonly TodoList[]): Array<[string, Array<[string, boolean, boolean]>]> =>
  lists.map((list) => [
    list.title,
    list.tasks.map((task) => [task.text, task.done, task.urgent] as [string, boolean, boolean]),
  ]);

describe('parseLists / serializeLists: criterios de aceptación', () => {
  it('1. lee el ejemplo: Casa (3), Trabajo (vacía) y Compras (1)', () => {
    assert.deepEqual(shape(parseLists(EXAMPLE, idGenerator())), [
      [
        'Casa',
        [
          ['Llamar al gestor', false, true],
          ['Comprar pilas', false, false],
          ['Pagar el IBI', true, false],
        ],
      ],
      ['Trabajo', []],
      ['Compras', [['Leche', false, false]]],
    ]);
  });

  it('2. escribe el ejemplo exacto', () => {
    assert.equal(serializeLists(parseLists(EXAMPLE, idGenerator())), EXAMPLE);
  });

  it('2b. fichero de la v2 sin secciones se lee como una lista «Tareas»', () => {
    assert.deepEqual(shape(parseLists('# Tareas\n\n- [ ] a\n- [x] b\n', idGenerator())), [
      ['Tareas', [['a', false, false], ['b', true, false]]],
    ]);
  });

  it('2b. fichero vacío o solo cabecera → una lista «Tareas» vacía', () => {
    assert.deepEqual(shape(parseLists('', idGenerator())), [['Tareas', []]]);
    assert.deepEqual(shape(parseLists('# Tareas\n', idGenerator())), [['Tareas', []]]);
  });

  it('2b. `## ` sin título usa «Tareas»', () => {
    assert.deepEqual(shape(parseLists('## \n', idGenerator())), [['Tareas', []]]);
  });

  it('2b. tareas antes y después de una sección van a su lista', () => {
    assert.deepEqual(shape(parseLists('- [ ] a\n## X\n- [ ] b', idGenerator())), [
      ['Tareas', [['a', false, false]]],
      ['X', [['b', false, false]]],
    ]);
  });

  it('2b. `### y` se ignora', () => {
    assert.deepEqual(shape(parseLists('### y\n- [ ] a\n', idGenerator())), [
      ['Tareas', [['a', false, false]]],
    ]);
  });

  it('3. acepta \\r\\n, BOM, `* [X]` y espacios iniciales', () => {
    const markdown = '\uFEFF## L\r\n\r\n* [X] a\r\n  - [ ] b\r\n';
    assert.deepEqual(shape(parseLists(markdown, idGenerator())), [
      ['L', [['b', false, false], ['a', true, false]]],
    ]);
  });

  it('4. las líneas sueltas se vuelven pendientes y `#`/vacías se ignoran', () => {
    const markdown = '# Título\n\ncomprar pan\n- comprar sal\n* comprar aceite\n';
    assert.deepEqual(shape(parseLists(markdown, idGenerator())), [
      [
        'Tareas',
        [
          ['comprar pan', false, false],
          ['comprar sal', false, false],
          ['comprar aceite', false, false],
        ],
      ],
    ]);
  });

  it('4b. una línea suelta `-` o `*` sin texto se ignora', () => {
    assert.deepEqual(shape(parseLists('-\n*\n- \n', idGenerator())), [['Tareas', []]]);
  });

  it('5. `!sin espacio` no es urgente y conserva el `!`', () => {
    const [list] = parseLists('- [ ] !sin espacio\n', idGenerator());
    assert.equal(list?.tasks[0]?.text, '!sin espacio');
    assert.equal(list?.tasks[0]?.urgent, false);
  });

  it('6. dentro de cada lista las hechas van al final conservando el orden relativo', () => {
    const markdown = '## L\n\n- [x] h1\n- [ ] p1\n- [x] h2\n- [ ] p2\n';
    assert.deepEqual(shape(parseLists(markdown, idGenerator())), [
      [
        'L',
        [
          ['p1', false, false],
          ['p2', false, false],
          ['h1', true, false],
          ['h2', true, false],
        ],
      ],
    ]);
  });

  it('12. ida y vuelta con `#`, corchetes, `!` y acentos', () => {
    const original: TodoList[] = [
      {
        id: 'L1',
        title: '#Casa [ ] !',
        tasks: [
          { id: 'a', text: 'Llamar a #Ana', done: false, urgent: true },
          { id: 'b', text: 'texto con [ ] corchetes', done: false, urgent: false },
          { id: 'c', text: 'Café con acentos', done: true, urgent: false },
        ],
      },
      { id: 'L2', title: 'Trabajo !', tasks: [] },
    ];
    const again = parseLists(serializeLists(original), idGenerator());
    assert.deepEqual(shape(again), shape(original));
  });

  it('lista vacía: serializa solo la cabecera', () => {
    assert.equal(serializeLists([]), '# Tareas\n');
  });

  it('títulos repetidos: dos listas «A» con ids distintos e ida y vuelta intacta', () => {
    const markdown = '# Tareas\n\n## A\n\n- [ ] a1\n\n## A\n\n- [ ] a2\n';
    const lists = parseLists(markdown, idGenerator());
    assert.deepEqual(
      lists.map((list) => list.title),
      ['A', 'A'],
    );
    assert.equal(lists.length, 2);
    assert.notEqual(lists[0]?.id, lists[1]?.id);
    assert.deepEqual(
      lists.map((list) => list.tasks.map((t) => t.text)),
      [['a1'], ['a2']],
    );
    assert.equal(serializeLists(lists), markdown);
  });
});
