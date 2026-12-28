// Pruebas del orden de las apps en la barra.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeAppOrder, orderedApps } from '../src/app-order.ts';

const ENTRIES = ['gmail', 'memento', 'codice', 'todo'].map((id) => ({ id }));
const ids = (order: string[]): string[] => orderedApps(ENTRIES, order).map((entry) => entry.id);

test('sin orden guardado vale el del registro', () => {
  assert.deepEqual(ids([]), ['gmail', 'memento', 'codice', 'todo']);
});

test('las apps que no están en el orden guardado van al final y los ids ajenos se ignoran', () => {
  assert.deepEqual(ids(['todo', 'retirada', 'memento']), ['todo', 'memento', 'gmail', 'codice']);
});

test('al reordenar, una app quitada conserva su hueco', () => {
  assert.deepEqual(
    mergeAppOrder(['gmail', 'memento', 'codice', 'todo'], ['gmail', 'codice', 'todo'], ['todo', 'gmail', 'codice']),
    ['todo', 'memento', 'gmail', 'codice'],
  );
});

test('se rechaza lo que no sea una permutación de las apps puestas', () => {
  const all = ['gmail', 'memento'];
  for (const bad of [null, 'gmail', ['gmail'], ['gmail', 'gmail'], ['gmail', 'codice'], ['gmail', 3]]) {
    assert.equal(mergeAppOrder(all, all, bad), null);
  }
});
