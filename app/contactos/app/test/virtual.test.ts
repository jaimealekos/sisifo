// Criterio 4: ventana virtual de 5.000 contactos con menos de 60 filas en el DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { account, book, contact } from './support.ts';
import { buildEntries } from '../src/list/grouping.ts';
import {
  ROW_HEIGHT,
  edgeSelection,
  layoutEntries,
  moveSelection,
  revealContact,
  selectByLetter,
  visibleRows,
} from '../src/list/virtual.ts';

function manyEntries(count: number) {
  const contacts = Array.from({ length: count }, (_, index) =>
    contact('b1', `c${index}`, { givenName: `Nombre ${String(index).padStart(4, '0')}` }),
  );
  return buildEntries(contacts, [book({ id: 'b1' })], [account()], 'given');
}

test('5.000 contactos dejan menos de 60 filas visibles', () => {
  const entries = manyEntries(5000);
  const layout = layoutEntries(entries);
  const rows = visibleRows(layout, 0, 600);
  assert.ok(rows.length < 60, `filas visibles: ${rows.length}`);
  assert.ok(rows.some((row) => row.kind === 'contact'));
  const middle = visibleRows(layout, 56 * 2500, 600);
  assert.ok(middle.length < 60, `filas visibles en el centro: ${middle.length}`);
  assert.equal(layout.totalHeight > 5000 * ROW_HEIGHT, true);
});

test('las flechas, Inicio, Fin y una letra mueven la selección', () => {
  const entries = manyEntries(30);
  const first = moveSelection(entries, null, 1);
  assert.equal(first, entries[0]!.key);
  const second = moveSelection(entries, first!, 1);
  assert.equal(second, entries[1]!.key);
  assert.equal(moveSelection(entries, second!, -1), first);
  assert.equal(edgeSelection(entries, 'first'), entries[0]!.key);
  assert.equal(edgeSelection(entries, 'last'), entries[entries.length - 1]!.key);

  const named = buildEntries(
    [
      contact('b1', 'a', { givenName: 'Ana' }),
      contact('b1', 'b', { givenName: 'Bea' }),
      contact('b1', 'c', { givenName: 'Beto' }),
      contact('b1', 'd', { givenName: 'Carlos' }),
    ],
    [book({ id: 'b1' })],
    [account()],
    'given',
  );
  assert.equal(selectByLetter(named, named[0]!.key, 'c'), named[3]!.key);
  assert.equal(selectByLetter(named, named[0]!.key, 'b'), named[1]!.key);
  assert.equal(selectByLetter(named, named[0]!.key, 'z'), null);
});

test('la fila seleccionada se desplaza dentro de la ventana', () => {
  const entries = manyEntries(100);
  const layout = layoutEntries(entries);
  const top = revealContact(layout, 80, 0, 600);
  assert.ok(top > 0);
  const row = layout.rows.find((item) => item.kind === 'contact' && item.contactIndex === 80)!;
  assert.ok(row.top >= top && row.top + row.height <= top + 600);
  const first = layout.rows.find((item) => item.kind === 'contact' && item.contactIndex === 0)!;
  assert.equal(revealContact(layout, 0, top, 600), first.top);
});

test('las cabeceras de letra también ocupan filas virtuales', () => {
  const names = ['Ana', 'Bea', 'Carlos'];
  const entries = buildEntries(
    names.map((givenName, index) => contact('b1', `c${index}`, { givenName })),
    [book({ id: 'b1' })],
    [account()],
    'given',
  );
  const layout = layoutEntries(entries);
  assert.deepEqual(
    layout.rows.map((row) => (row.kind === 'letter' ? row.letter : row.entry.name)),
    ['A', 'Ana', 'B', 'Bea', 'C', 'Carlos'],
  );
});
