import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyFields,
  visibleName,
  sortKey,
  compareContacts,
  matches,
  changedFields,
  SourceError,
} from '../src/index.ts';
import type { ContactFields, StoredContact } from '../src/index.ts';

const contact = (fields: Partial<ContactFields>): ContactFields => ({ ...emptyFields(), ...fields });

describe('visibleName', () => {
  it('prefiere displayName', () => {
    assert.equal(visibleName(contact({ displayName: 'Íñigo Peña', givenName: 'Íñigo' })), 'Íñigo Peña');
  });
  it('usa nombre y apellido si no hay displayName', () => {
    assert.equal(visibleName(contact({ givenName: 'Íñigo', familyName: 'Peña' })), 'Íñigo Peña');
  });
  it('sin nombre usa la empresa; sin nada, cadena vacía', () => {
    assert.equal(visibleName(contact({ company: 'ACME' })), 'ACME');
    assert.equal(visibleName(emptyFields()), '');
  });
  it('sin nombre ni empresa usa primer correo y luego primer teléfono', () => {
    const withEmail = contact({ emails: [{ value: 'a@b.c', kind: 'work', label: null }] });
    assert.equal(visibleName(withEmail), 'a@b.c');
    const withPhone = contact({ phones: [{ value: '+34 600', kind: 'mobile', label: null }] });
    assert.equal(visibleName(withPhone), '+34 600');
  });
});

describe('emptyFields', () => {
  it('devuelve estructuras nuevas en cada llamada', () => {
    const a = emptyFields();
    const b = emptyFields();
    assert.deepEqual(a, b);
    assert.notEqual(a.emails, b.emails);
    assert.notEqual(a.phones, b.phones);
    assert.notEqual(a.addresses, b.addresses);
    assert.notEqual(a.groups, b.groups);
  });
});

describe('matches', () => {
  const inigo = contact({ givenName: 'Íñigo', familyName: 'Peña' });

  it('encuentra sin acentos ni mayúsculas', () => {
    const c = contact({ givenName: 'Íñigo', familyName: 'Peña' });
    assert.equal(matches(c, 'pena'), true);
    assert.equal(matches(c, 'inigo pe'), true);
    assert.equal(matches(c, 'inigo gomez'), false);
  });

  it('consulta vacía devuelve true', () => {
    assert.equal(matches(inigo, ''), true);
    assert.equal(matches(inigo, '   '), true);
  });

  it('busca teléfonos por dígitos con 3 o más', () => {
    const c = contact({ givenName: 'Ana', phones: [{ value: '+34 600 12 34 56', kind: 'mobile', label: null }] });
    assert.equal(matches(c, '600123'), true);
    assert.equal(matches(c, '600'), true);
    assert.equal(matches(c, '60'), false);
  });

  it('exige todas las palabras', () => {
    assert.equal(matches(inigo, 'pena inigo'), true);
    assert.equal(matches(inigo, 'pena otra'), false);
  });
});

describe('compareContacts', () => {
  const stored = (familyName: string): StoredContact => ({
    bookId: 'b',
    remoteId: familyName,
    version: null,
    raw: '',
    fields: contact({ familyName }),
    photo: null,
  });

  it('ordena Álvarez entre Alonso y Amor', () => {
    const names = ['Amor', 'Álvarez', 'Alonso'];
    const sorted = names.map(stored).sort((a, b) => compareContacts(a, b, 'family'));
    assert.deepEqual(sorted.map((c) => c.fields.familyName), ['Alonso', 'Álvarez', 'Amor']);
  });

  it('sortKey ordena por nombre de pila o por apellido', () => {
    const f = contact({ givenName: 'Íñigo', familyName: 'Peña' });
    assert.equal(sortKey(f, 'given'), 'Íñigo Peña');
    assert.equal(sortKey(f, 'family'), 'Peña Íñigo');
  });
});

describe('changedFields', () => {
  it('detecta cambiar solo la etiqueta de un correo', () => {
    const before = contact({ emails: [{ value: 'a@b.c', kind: 'work', label: null }] });
    const after = contact({ emails: [{ value: 'a@b.c', kind: 'custom', label: 'Facturas' }] });
    assert.deepEqual(changedFields(before, after), ['emails']);
  });

  it('no marca nada si son iguales', () => {
    const f = contact({
      givenName: 'Ana',
      emails: [{ value: 'a@b.c', kind: 'work', label: null }],
      birthday: { year: 2000, month: 1, day: 2 },
      groups: ['Amigos'],
    });
    assert.deepEqual(changedFields(f, structuredClone(f)), []);
  });
});

describe('SourceError', () => {
  it('guarda tipo, estado y reintento', () => {
    const e = new SourceError('rateLimit', 'demasiadas peticiones', 429, 1500);
    assert.equal(e instanceof Error, true);
    assert.equal(e.kind, 'rateLimit');
    assert.equal(e.status, 429);
    assert.equal(e.retryAfterMs, 1500);
    assert.equal(e.message, 'demasiadas peticiones');
  });

  it('valores por defecto nulos', () => {
    const e = new SourceError('network', 'sin red');
    assert.equal(e.status, null);
    assert.equal(e.retryAfterMs, null);
  });
});

it('busca un teléfono escrito con espacios y signos', () => {
  const fields = { ...emptyFields(), phones: [{ value: '+34 600 12 34 56', kind: 'mobile' as const, label: null }] };
  assert.equal(matches(fields, '600 12 34 56'), true);
  assert.equal(matches(fields, '(600) 12-34'), true);
  assert.equal(matches(fields, '601 12 34'), false);
});
