// Criterios 1, 2 y 5 del contrato: CSV de Todoist, Tasks.json
// de Google Tasks, títulos sin choque y deshacer la importación.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLists, serializeLists } from '../src/format.ts';
import { setLanguage } from '../src/i18n/index.ts';
import { parseCsv } from '../src/import/csv.ts';
import { DEFAULT_LIST_TITLE, type TodoList } from '../src/model.ts';
import {
  GOOGLE_TASKS_FORMAT_ERROR,
  TODOIST_FORMAT_ERROR,
  applyImport,
  parseGoogleTasksFiles,
  parseGoogleTasksJson,
  parseTodoistCsv,
  parseTodoistFiles,
  undoImport,
  type ImportResult,
} from '../src/import/index.ts';
import { idGenerator } from './helpers.ts';

/** Títulos y, por tarea, [texto, hecha, urgente]. */
const shape = (result: ImportResult): Array<[string, Array<[string, boolean, boolean]>]> =>
  result.lists.map((list) => [
    list.title,
    list.tasks.map((task) => [task.text, task.done, task.urgent] as [string, boolean, boolean]),
  ]);

const titles = (lists: readonly TodoList[]): string[] => lists.map((list) => list.title);

describe('Todoist CSV', () => {
  it('1. lee comas, comillas, saltos de línea y BOM dentro de un campo', () => {
    const csv =
      '\uFEFFTYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,LABELS,DATE,STATUS\r\n' +
      'task,"Llamar, a ""Ana""\nsegunda línea \uFEFFcon BOM",,2,1,,,\r\n';
    const result = parseTodoistCsv('Mi proyecto.csv', csv, idGenerator());
    assert.deepEqual(shape(result), [
      ['Mi proyecto', [['Llamar, a "Ana" segunda línea con BOM', false, false]]],
    ]);
    assert.deepEqual(result.summary, { lists: 1, tasks: 1, discarded: { dates: 0, notes: 0 } });
  });

  it('2. un fichero de otro formato da un error que dice qué se esperaba', () => {
    assert.throws(
      () => parseTodoistCsv('Otro.json', '{"items": []}', idGenerator()),
      { message: TODOIST_FORMAT_ERROR },
    );
    assert.throws(
      () => parseTodoistCsv('Contactos.csv', 'Name,Email\nAna,ana@example.com\n', idGenerator()),
      { message: TODOIST_FORMAT_ERROR },
    );
    assert.throws(() => parseTodoistCsv('Vacío.csv', '', idGenerator()), {
      message: TODOIST_FORMAT_ERROR,
    });
    assert.match(TODOIST_FORMAT_ERROR, /TYPE/);
    assert.match(TODOIST_FORMAT_ERROR, /CONTENT/);
  });

  it('un CSV cortado dentro de unas comillas da error, no una tarea gigante', () => {
    assert.throws(() => parseCsv('TYPE,CONTENT\ntask,"a\ntask,b\ntask,c\n'), /comillas sin cerrar/);
  });

  it('secciones, prioridad 1, hechas, subtareas, notas y fechas descartadas', () => {
    const csv = [
      'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,LABELS,DATE,STATUS',
      'task,Tarea suelta,,1,1,,,',
      'section,Casa,,,1,,,',
      'task,Comprar pan,Una nota,4,2,,2026-01-02,',
      'task,Pagar luz,,2,1,,,completed',
      'note,Una nota suelta,,0,1,,,',
      'section,Trabajo,,0,1,,,',
      'task,Informe,,1,2,,,completed',
      '',
    ].join('\n');
    const result = parseTodoistCsv('Proyecto.csv', csv, idGenerator());
    assert.deepEqual(shape(result), [
      ['Proyecto', [['Tarea suelta', false, true]]],
      [
        'Proyecto · Casa',
        [
          ['Comprar pan', false, false],
          ['Pagar luz', true, false],
        ],
      ],
      ['Proyecto · Trabajo', [['Informe', true, true]]],
    ]);
    assert.deepEqual(result.summary, {
      lists: 3,
      tasks: 4,
      discarded: { dates: 1, notes: 2 },
    });
  });

  it('varios CSV suman listas, tareas y descartes', () => {
    const files = [
      {
        name: 'Casa.csv',
        text: 'TYPE,CONTENT\nsection,Compras\ntask,Leche\nnote,nota\n',
      },
      {
        name: 'Trabajo.csv',
        text: 'TYPE,CONTENT,DATE\ntask,Informe,2026-01-02\n',
      },
    ];
    const result = parseTodoistFiles(files, idGenerator());
    assert.deepEqual(shape(result), [
      ['Casa · Compras', [['Leche', false, false]]],
      ['Trabajo', [['Informe', false, false]]],
    ]);
    assert.deepEqual(result.summary, {
      lists: 2,
      tasks: 2,
      discarded: { dates: 1, notes: 1 },
    });
    assert.deepEqual(parseTodoistFiles([], idGenerator()).summary, {
      lists: 0,
      tasks: 0,
      discarded: { dates: 0, notes: 0 },
    });
  });
});

describe('Google Tasks Tasks.json', () => {
  it('cada lista es una lista y completed pasa a hecha', () => {
    const json = JSON.stringify([
      {
        title: 'Personal',
        tasks: [
          {
            title: 'Leche',
            notes: 'Comprar',
            due: '2026-01-02T00:00:00.000Z',
            status: 'needsAction',
          },
          { title: 'Pagar', status: 'completed' },
        ],
      },
      { title: 'Trabajo', tasks: [] },
    ]);
    const result = parseGoogleTasksJson('Tasks.json', json, idGenerator());
    assert.deepEqual(shape(result), [
      [
        'Personal',
        [
          ['Leche', false, false],
          ['Pagar', true, false],
        ],
      ],
      ['Trabajo', []],
    ]);
    assert.deepEqual(result.summary, {
      lists: 2,
      tasks: 2,
      discarded: { dates: 1, notes: 1 },
    });
  });

  it('acepta listas y tareas envueltas en items; lista sin título usa la de por defecto', () => {
    const json = JSON.stringify({
      items: [
        {
          tasks: { items: [{ title: 'Hecha', status: 'completed' }] },
        },
      ],
    });
    const result = parseGoogleTasksJson('Tasks.json', json, idGenerator());
    assert.deepEqual(shape(result), [[DEFAULT_LIST_TITLE, [['Hecha', true, false]]]]);
  });

  it('2. un fichero de otro formato da un error que dice qué se esperaba', () => {
    assert.throws(
      () => parseGoogleTasksJson('Proyecto.csv', 'TYPE,CONTENT\ntask,a\n', idGenerator()),
      { message: GOOGLE_TASKS_FORMAT_ERROR },
    );
    assert.throws(
      () => parseGoogleTasksJson('Otro.json', '{"hoy":"2026-01-01"}', idGenerator()),
      { message: GOOGLE_TASKS_FORMAT_ERROR },
    );
    assert.throws(() => parseGoogleTasksJson('Tasks.json', '[1, 2]', idGenerator()), {
      message: GOOGLE_TASKS_FORMAT_ERROR,
    });
    assert.throws(() => parseGoogleTasksJson('Otro.json', '{"items":[{"id":1}]}', idGenerator()), {
      message: GOOGLE_TASKS_FORMAT_ERROR,
    });
    assert.match(GOOGLE_TASKS_FORMAT_ERROR, /Google Tasks/);
  });

  it('varios Tasks.json suman listas, tareas y descartes', () => {
    const files = [
      { name: 'Tasks.json', text: JSON.stringify([{ title: 'A', tasks: [{ title: 'a' }] }]) },
      {
        name: 'Tasks.json',
        text: JSON.stringify([
          { title: 'B', tasks: [{ title: 'b', notes: 'n', due: '2026-01-02' }] },
        ]),
      },
    ];
    const result = parseGoogleTasksFiles(files, idGenerator());
    assert.deepEqual(titles(result.lists), ['A', 'B']);
    assert.deepEqual(result.summary, {
      lists: 2,
      tasks: 2,
      discarded: { dates: 1, notes: 1 },
    });
  });
});

describe('mensajes en inglés', () => {
  it('los tres errores de formato se traducen con el idioma en', () => {
    setLanguage('en');
    try {
      assert.throws(
        () => parseTodoistCsv('Otro.json', '{"items": []}', idGenerator()),
        { message: 'It is not a Todoist CSV: a header with the TYPE and CONTENT columns was expected.' },
      );
      assert.throws(
        () => parseGoogleTasksJson('Tasks.json', '{}', idGenerator()),
        { message: 'It is not a Google Tasks Tasks.json: a list of lists with tasks was expected.' },
      );
      assert.throws(
        () => parseCsv('"sin cerrar'),
        { message: 'The CSV is incomplete: there are unclosed quotes. Export it again.' },
      );
    } finally {
      setLanguage('es');
    }
  });
});

describe('aplicar y deshacer', () => {
  it('5. deshacer devuelve tareas.md al texto de antes y no mezcla tareas', () => {
    const before =
      '# Tareas\n\n## Casa\n\n- [ ] Existente\n\n## Casa (2)\n\n- [x] Hecha\n';
    const existing = parseLists(before, idGenerator());
    const imported = parseTodoistFiles(
      [{ name: 'Casa.csv', text: 'TYPE,CONTENT\ntask,Nueva\n' }],
      idGenerator(),
    );
    const applied = applyImport(existing, imported.lists);
    assert.deepEqual(titles(applied.lists), ['Casa', 'Casa (2)', 'Casa (3)']);
    assert.equal(applied.addedIds.length, 1);
    assert.equal(applied.lists[0]?.tasks.length, 1);
    assert.equal(applied.lists[2]?.tasks[0]?.text, 'Nueva');

    const undone = undoImport(applied.lists, applied.addedIds);
    assert.equal(serializeLists(undone), before);
    assert.deepEqual(undone, existing);
    assert.equal(serializeLists(existing), before);
  });

  it('los títulos importados no chocan entre sí ni con los existentes', () => {
    const existing: TodoList[] = [
      { id: 'l1', title: 'Casa', tasks: [] },
      { id: 'l2', title: 'Casa (2)', tasks: [] },
    ];
    const imported: TodoList[] = [
      { id: 'n1', title: 'Casa', tasks: [] },
      { id: 'n2', title: 'Casa', tasks: [] },
      { id: 'n3', title: 'Trabajo', tasks: [] },
    ];
    const applied = applyImport(existing, imported);
    assert.deepEqual(titles(applied.lists), [
      'Casa',
      'Casa (2)',
      'Casa (3)',
      'Casa (4)',
      'Trabajo',
    ]);
    assert.deepEqual(applied.addedIds, ['n1', 'n2', 'n3']);
    assert.deepEqual(undoImport(applied.lists, applied.addedIds), existing);
  });
});
