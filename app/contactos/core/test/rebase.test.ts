import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyFields } from '../src/model.ts';
import { rebaseFields } from '../src/rebase.ts';

const base = { ...emptyFields(), givenName: 'Ana', notes: 'vieja', groups: ['A', 'B'] };

test('conserva lo que cambió el servidor en otros campos', () => {
  const result = rebaseFields(base, { ...base, givenName: 'Eva' }, { ...base, notes: 'nueva' });
  assert.deepEqual(result, { fields: { ...base, givenName: 'Eva', notes: 'nueva' }, clashes: [] });
});

test('mismo campo con valores distintos: choca y va el del usuario', () => {
  const result = rebaseFields(base, { ...base, notes: 'mía' }, { ...base, notes: 'suya' });
  assert.deepEqual(result.clashes, ['notes']);
  assert.equal(result.fields.notes, 'mía');
});

test('mismo campo con el mismo valor: no choca', () => {
  const same = { ...base, notes: 'igual' };
  assert.deepEqual(rebaseFields(base, same, same).clashes, []);
});

test('los grupos se funden como conjunto', () => {
  const result = rebaseFields(base, { ...base, groups: ['B', 'C'] }, { ...base, groups: ['A', 'B', 'D'] });
  assert.deepEqual(result, { fields: { ...base, groups: ['B', 'D', 'C'] }, clashes: [] });
});

test('una lista cambiada en los dos lados choca sin perder lo que añadió el servidor', () => {
  const phone = (value: string) => ({ value, kind: 'mobile' as const, label: null });
  const start = { ...base, phones: [phone('1'), phone('2')] };
  const mine = { ...start, phones: [phone('1'), phone('9')] };
  const theirs = { ...start, phones: [phone('1'), phone('2'), phone('3')] };
  const result = rebaseFields(start, mine, theirs);
  assert.deepEqual(result.clashes, ['phones']);
  assert.deepEqual(result.fields.phones, [phone('1'), phone('3'), phone('9')]);
});

test('si el servidor solo reordenó la lista, no choca y vale el orden del usuario', () => {
  const [a, b, c] = ['1', '2', '3'].map((value) => ({ value, kind: 'home' as const, label: null }));
  const start = { ...base, phones: [a!, b!] };
  const result = rebaseFields(start, { ...start, phones: [c!, b!] }, { ...start, phones: [b!, a!] });
  assert.deepEqual(result.clashes, []);
  assert.deepEqual(result.fields.phones, [c, b]);
});
