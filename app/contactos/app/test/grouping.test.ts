// Criterio 2 (búsqueda), agrupación por letra y contactos repetidos en varias libretas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { account, book, contact, snapshot } from './support.ts';
import { buildEntries, contactKey, filterEntries, groupsOf, letterOf } from '../src/list/grouping.ts';

test('buscar «pena» encuentra «Íñigo Peña» y filtra sin tocar la clave seleccionada', () => {
  const entries = buildEntries(
    [
      contact('b1', 'c1', { givenName: 'Íñigo', familyName: 'Peña' }),
      contact('b1', 'c2', { givenName: 'Ana', familyName: 'Gómez' }),
    ],
    [book({ id: 'b1' })],
    [account()],
    'given',
  );
  const found = filterEntries(entries, 'pena', null);
  assert.deepEqual(found.map((entry) => entry.name), ['Íñigo Peña']);
  assert.equal(filterEntries(entries, '', null).length, 2);
  assert.equal(contactKey('b1', 'c1'), entries.find((entry) => entry.name === 'Íñigo Peña')!.key);
});

test('agrupa por la primera letra sin acento y ordena con el colador español', () => {
  assert.equal(letterOf('Álvarez'), 'A');
  assert.equal(letterOf('Íñigo Peña'), 'I');
  assert.equal(letterOf('42'), '#');
  const entries = buildEntries(
    [
      contact('b1', 'c1', { givenName: 'Amor' }),
      contact('b1', 'c2', { givenName: 'Álvarez' }),
      contact('b1', 'c3', { givenName: 'Alonso' }),
    ],
    [book({ id: 'b1' })],
    [account()],
    'given',
  );
  assert.deepEqual(entries.map((entry) => entry.name), ['Alonso', 'Álvarez', 'Amor']);
  assert.deepEqual(entries.map((entry) => entry.letter), ['A', 'A', 'A']);
});

test('el mismo contacto en dos libretas sale una vez por libreta', () => {
  const entries = buildEntries(
    [contact('b1', 'same', { givenName: 'Ana' }), contact('b2', 'same', { givenName: 'Ana' })],
    [book({ id: 'b1' }), book({ id: 'b2', accountId: 'acc2', name: 'Trabajo' })],
    [account(), account({ id: 'acc2', label: 'trabajo@example.com' })],
    'given',
  );
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0]!.key, entries[1]!.key);
  assert.deepEqual(entries.map((entry) => entry.account?.label).sort(), ['trabajo@example.com', 'yo@example.com']);
});

test('una libreta oculta no aporta contactos y los grupos salen sin repetir', () => {
  const entries = buildEntries(
    [
      contact('b1', 'c1', { givenName: 'Ana', groups: ['Familia', 'Amigos'] }),
      contact('b2', 'c2', { givenName: 'Luis', groups: ['Familia'] }),
    ],
    [book({ id: 'b1' }), book({ id: 'b2', visible: false })],
    [account()],
    'given',
  );
  assert.equal(entries.length, 1);
  assert.deepEqual(groupsOf(entries), ['Amigos', 'Familia']);
  assert.equal(filterEntries(entries, '', 'Familia').length, 1);
  assert.equal(filterEntries(entries, '', 'Trabajo').length, 0);
});

test('la búsqueda usa los campos del contacto y no la clave de la libreta', () => {
  const entries = buildEntries(
    [contact('b1', 'c1', { givenName: 'Ana', company: 'Acme' })],
    [book({ id: 'b1' })],
    [account()],
    'given',
  );
  assert.equal(filterEntries(entries, 'acme', null).length, 1);
  assert.equal(filterEntries(entries, 'book1', null).length, 0);
});

test('snapshot con varias cuentas conserva la referencia a la cuenta de cada libreta', () => {
  const snap = snapshot({
    accounts: [account(), account({ id: 'acc2' })],
    books: [book({ id: 'b1', accountId: 'acc1' }), book({ id: 'b2', accountId: 'acc2' })],
    contacts: [contact('b2', 'c1', { givenName: 'Ana' })],
  });
  const entries = buildEntries(snap.contacts, snap.books, snap.accounts, 'given');
  assert.equal(entries[0]!.account?.id, 'acc2');
});
