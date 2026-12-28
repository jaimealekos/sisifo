import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchVault } from '../../src/shell/search.ts';

function paths(
  files: { path: string; text: string; mtime: number }[],
  query: string,
  options: { caseSensitive?: boolean; sort?: 'relevance' | 'name' | 'mtime' } = {},
): string[] {
  return searchVault(files, query, {
    caseSensitive: options.caseSensitive ?? false,
    sort: options.sort ?? 'relevance',
  }).map((result) => result.path);
}

test('searchVault: «café» encuentra «Cafe» y «CAFÉ» (acentos siempre ignorados)', () => {
  const files = [
    { path: 'Cafe.md', text: 'una nota Cafe', mtime: 1 },
    { path: 'CAFÉ.md', text: 'otra nota CAFÉ', mtime: 2 },
  ];
  assert.deepEqual(paths(files, 'café').sort(), ['CAFÉ.md', 'Cafe.md']);
});

test('searchVault: con caseSensitive «Café» no encuentra «CAFÉ»', () => {
  const files = [
    { path: 'Café.md', text: 'texto Café', mtime: 1 },
    { path: 'CAFÉ.md', text: 'texto CAFÉ', mtime: 2 },
  ];
  assert.deepEqual(paths(files, 'Café', { caseSensitive: true }), ['Café.md']);
});

test('searchVault: dos palabras solo coinciden si están en la misma línea', () => {
  const files = [
    { path: 'A.md', text: 'primera línea\nhola mundo\n', mtime: 1 },
    { path: 'B.md', text: 'hola\nmundo\n', mtime: 2 },
  ];
  assert.deepEqual(paths(files, 'hola mundo'), ['A.md']);
});

test('searchVault: máximo 5 coincidencias por fichero', () => {
  const text = Array.from({ length: 8 }, () => 'objetivo').join('\n');
  const result = searchVault([{ path: 'A.md', text, mtime: 1 }], 'objetivo', {
    caseSensitive: false,
    sort: 'relevance',
  });
  assert.equal(result[0]?.hits.length, 5);
});

test('searchVault: solo nombre → nameMatch y sin hits; con relevancia va antes que solo texto', () => {
  const files = [
    { path: 'Notas/Cafe.md', text: 'sin coincidencia', mtime: 1 },
    { path: 'Otra.md', text: 'habla de café', mtime: 2 },
  ];
  const result = searchVault(files, 'cafe', { caseSensitive: false, sort: 'relevance' });
  assert.equal(result[0]?.path, 'Notas/Cafe.md');
  assert.notEqual(result[0]?.nameMatch, null);
  assert.deepEqual(result[0]?.hits, []);
  assert.equal(result[1]?.path, 'Otra.md');
});

test('searchVault: sort mtime ordena por fecha descendente', () => {
  const files = [
    { path: 'Vieja.md', text: 'café', mtime: 1 },
    { path: 'Nueva.md', text: 'café', mtime: 3 },
    { path: 'Media.md', text: 'café', mtime: 2 },
  ];
  assert.deepEqual(paths(files, 'café', { sort: 'mtime' }), ['Nueva.md', 'Media.md', 'Vieja.md']);
});

test('searchVault: no supera 200 aciertos de texto en total', () => {
  const files = Array.from({ length: 50 }, (_, index) => ({
    path: `F${index}.md`,
    text: 'objetivo\nobjetivo\nobjetivo\nobjetivo\nobjetivo',
    mtime: index,
  }));
  const results = searchVault(files, 'objetivo', { caseSensitive: false, sort: 'relevance' });
  const total = results.reduce((count, result) => count + result.hits.length, 0);
  assert.equal(total, 200);
});

test('searchVault: consulta vacía no devuelve nada', () => {
  assert.deepEqual(paths([{ path: 'A.md', text: 'hola', mtime: 1 }], '   '), []);
});
