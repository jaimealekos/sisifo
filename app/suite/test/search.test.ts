// Pruebas de la búsqueda coordinada de todas las apps.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../suite-ui/src/i18n/index.ts';
import { searchAll, type SearchPart, type SearchSource } from '../src/search.ts';
import type { SearchResult } from '../src/suite-contract.ts';

afterEach(() => setLanguage('es'));

const result = (id: string): SearchResult => ({ id, title: id, detail: '' });

test('con menos de dos caracteres no se pregunta a ninguna app', async () => {
  let calls = 0;
  const parts: SearchPart[] = [];
  const source: SearchSource = {
    id: 'memento',
    name: 'Memento',
    ready: true,
    search: async () => {
      calls++;
      return [];
    },
  };
  await searchAll([source], ' a ', 8, (part) => parts.push(part));
  assert.equal(calls, 0);
  assert.deepEqual(parts, []);
});

test('pregunta solo a apps listas con búsqueda, limita resultados y entrega por app', async () => {
  const seen: Array<[string, number]> = [];
  const make = (id: string, ready: boolean): SearchSource => ({
    id,
    name: id,
    ready,
    search: async (query, limit) => {
      seen.push([query, limit]);
      return [result(`${id}-1`), result(`${id}-2`), result(`${id}-3`)];
    },
  });
  const parts: SearchPart[] = [];
  await searchAll(
    [make('memento', true), make('gmail', false), { id: 'codice', name: 'Codice', ready: true }],
    '  reunion ',
    2,
    (part) => parts.push(part),
  );
  assert.deepEqual(seen, [['reunion', 2]]);
  assert.deepEqual(parts, [{ appId: 'memento', results: [result('memento-1'), result('memento-2')] }]);
});

test('un fallo o un tiempo agotado no impide que las demás app respondan', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fast: SearchSource = {
    id: 'todo',
    name: 'To-do',
    ready: true,
    search: async () => [result('tarea')],
  };
  const failing: SearchSource = {
    id: 'codice',
    name: 'Codice',
    ready: true,
    search: async () => {
      throw new Error('vault cerrado');
    },
  };
  const slow: SearchSource = {
    id: 'memento',
    name: 'Memento',
    ready: true,
    search: () => new Promise<SearchResult[]>(() => {}),
  };
  const parts: SearchPart[] = [];
  const run = searchAll([slow, failing, fast], 'reunion', 8, (part) => parts.push(part));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(parts.some((part) => part.appId === 'todo' && part.results.length === 1));
  assert.ok(parts.some((part) => part.appId === 'codice' && part.error === 'No se pudo buscar en Codice'));
  assert.ok(!parts.some((part) => part.appId === 'memento'));
  t.mock.timers.tick(5000);
  await run;
  const slowPart = parts.find((part) => part.appId === 'memento');
  assert.deepEqual(slowPart, { appId: 'memento', results: [], error: 'No se pudo buscar en Memento', cause: 'tiempo agotado' });
});

test('el aviso de error se traduce al inglés', async () => {
  setLanguage('en');
  const parts: SearchPart[] = [];
  await searchAll(
    [
      {
        id: 'memento',
        name: 'Memento',
        ready: true,
        search: async () => {
          throw new Error('roto');
        },
      },
    ],
    'reunion',
    8,
    (part) => parts.push(part),
  );
  assert.deepEqual(parts, [{ appId: 'memento', results: [], error: 'Could not search Memento', cause: 'roto' }]);
});

test('una consulta nueva descarta las respuestas de la anterior', async () => {
  let resolveOld!: (results: SearchResult[]) => void;
  const oldPromise = new Promise<SearchResult[]>((resolve) => {
    resolveOld = resolve;
  });
  const oldParts: SearchPart[] = [];
  const oldRun = searchAll(
    [{ id: 'memento', name: 'Memento', ready: true, search: () => oldPromise }],
    'reunion',
    8,
    (part) => oldParts.push(part),
  );
  const newParts: SearchPart[] = [];
  await searchAll(
    [{ id: 'memento', name: 'Memento', ready: true, search: async () => [result('nuevo')] }],
    'reunión',
    8,
    (part) => newParts.push(part),
  );
  resolveOld([result('viejo')]);
  await oldRun;
  assert.deepEqual(oldParts, []);
  assert.deepEqual(newParts, [{ appId: 'memento', results: [result('nuevo')] }]);
});
