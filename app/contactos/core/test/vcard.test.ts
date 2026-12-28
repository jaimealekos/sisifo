import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFields } from '../src/model.ts';
import type { ContactFields } from '../src/model.ts';
import {
  VCardError,
  splitCards,
  readCard,
  createCard,
  patchCard,
} from '../src/vcard/index.ts';

const contact = (fields: Partial<ContactFields>): ContactFields => ({ ...emptyFields(), ...fields });

describe('criterios del contrato vCard', () => {
  it('1. iCloud: item1.EMAIL con item1.X-ABLabel:Estudio da correo custom Estudio', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'item1.EMAIL;TYPE=INTERNET:ana@estudio.es',
      'item1.X-ABLabel:Estudio',
      'END:VCARD',
      '',
    ].join('\r\n');
    const result = readCard(card);
    assert.deepEqual(result.fields.emails, [
      { value: 'ana@estudio.es', kind: 'custom', label: 'Estudio' },
    ]);
  });

  it('2. Cambiar solo el teléfono deja la tarjeta entera idéntica salvo el valor del TEL', () => {
    const original = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:Peña;Ana;;;',
      'TEL;type=CELL;X-RARO=1:+34 600 00 00 00',
      'X-DESCONOCIDA;param="a;b":valor\\ con\\, escapes',
      'PHOTO;ENCODING=b;TYPE=JPEG:AAAA',
      ' BBBB',
      ' CCCC',
      'EMAIL;TYPE=WORK:ana@example.es',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(original).fields;
    const after: ContactFields = {
      ...before,
      phones: [{ value: '+34 611 11 11 11', kind: 'mobile', label: null }],
    };
    const patched = patchCard(original, before, after);
    const expected = original.replace('+34 600 00 00 00', '+34 611 11 11 11');
    assert.equal(patched, expected);
  });

  it('3. 2.1 quoted-printable UTF-8 con continuación = y CHARSET ISO-8859-1', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Pe=C3=B1a;=C3=8D=C3=B1=',
      'igo',
      'FN;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Jos=E9',
      'END:VCARD',
    ].join('\n');
    const result = readCard(card);
    assert.equal(result.fields.familyName, 'Peña');
    assert.equal(result.fields.givenName, 'Íñigo');
    assert.equal(result.fields.displayName, 'José');
  });

  it('4. leer(createCard(x)) devuelve los mismos campos con comas, punto y coma, saltos y emojis', () => {
    const fields = contact({
      givenName: 'Íñigo; 😀',
      familyName: 'Peña, Jr.',
      displayName: 'Íñigo, "Peña"; 😀\nSegunda línea',
      nickname: 'Iñi, 😀',
      company: 'ACME; S.L.',
      department: 'I+D, 😀',
      jobTitle: 'Jefe; 😀',
      emails: [
        { value: 'ana@example.es', kind: 'home', label: null },
        { value: 'otro@example.es', kind: 'custom', label: 'Estudio, 😀' },
      ],
      phones: [
        { value: '+34 600 00 00 00', kind: 'mobile', label: null },
        { value: '91 000 00 00', kind: 'work', label: null },
      ],
      urls: [{ value: 'https://example.es/a,b;c', kind: 'other', label: null }],
      addresses: [
        {
          street: 'Calle; 1, 😀',
          city: 'Madrid',
          region: 'Madrid',
          postalCode: '28001',
          country: 'España',
          kind: 'home',
          label: null,
        },
      ],
      birthday: { year: 1985, month: 4, day: 12 },
      notes: 'Línea 1; con, comas\nLínea 2 😀',
      groups: ['Amigos, 😀', 'Trabajo; serio'],
    });
    const card = createCard('uid-123', fields);
    const read = readCard(card);
    assert.equal(read.uid, 'uid-123');
    assert.deepEqual(read.fields, fields);
  });

  it('5. patchCard sin cambios devuelve la misma cadena', () => {
    const fields = contact({ displayName: 'Ana', emails: [], birthday: { year: null, month: 4, day: 12 } });
    const card = createCard('u1', fields);
    assert.equal(patchCard(card, fields, structuredClone(fields)), card);
  });

  it('6. Cambiar el nombre conserva el segundo nombre y el tratamiento', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Íñigo Peña',
      'N:Peña;Íñigo;Segundo;Dr.;',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = { ...before, givenName: 'Andrés' };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('N:Peña;Andrés;Segundo;Dr.;'));
    const read = readCard(patched).fields;
    assert.equal(read.givenName, 'Andrés');
    assert.equal(read.familyName, 'Peña');
  });

  it('7. BDAY con X-APPLE-OMIT-YEAR da año null', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-12',
      'END:VCARD',
      '',
    ].join('\r\n');
    assert.deepEqual(readCard(card).fields.birthday, { year: null, month: 4, day: 12 });
  });

  it('8. Tres tarjetas seguidas con BOM dan tres', () => {
    const one = createCard('u', contact({ displayName: 'Ana' }));
    const text = `\uFEFF${one}\uFEFF${one}\uFEFF${one}`;
    const cards = splitCards(text);
    assert.equal(cards.length, 3);
    for (const card of cards) {
      assert.equal(readCard(card).fields.displayName, 'Ana');
    }
  });
});

describe('reglas adicionales vCard', () => {
  it('lanza VCardError en castellano sin BEGIN o END', () => {
    assert.throws(
      () => readCard('VERSION:3.0\r\nFN:Ana\r\nEND:VCARD\r\n'),
      (error: unknown) => error instanceof VCardError && /tarjeta/i.test(error.message),
    );
    assert.throws(
      () => readCard('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ana\r\n'),
      (error: unknown) => error instanceof VCardError && /tarjeta/i.test(error.message),
    );
  });

  it('etiquetas TYPE CELL/HOME/WORK y X-ABLabel con centinelas', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'TEL;TYPE=CELL:+34 600',
      'TEL;TYPE=HOME:+34 611',
      'TEL;TYPE=WORK:+34 622',
      'item2.EMAIL:ana@x.es',
      'item2.X-ABLabel:_$!<Home>!$_',
      'item3.URL:https://x.es',
      'item3.X-ABLabel:_$!<Work>!$_',
      'item4.TEL:+34 633',
      'item4.X-ABLabel:_$!<Mobile>!$_',
      'item5.EMAIL:otro@x.es',
      'item5.X-ABLabel:_$!<Other>!$_',
      'END:VCARD',
    ].join('\r\n');
    const fields = readCard(card).fields;
    assert.deepEqual(fields.phones, [
      { value: '+34 600', kind: 'mobile', label: null },
      { value: '+34 611', kind: 'home', label: null },
      { value: '+34 622', kind: 'work', label: null },
      { value: '+34 633', kind: 'mobile', label: null },
    ]);
    assert.deepEqual(fields.emails, [
      { value: 'ana@x.es', kind: 'home', label: null },
      { value: 'otro@x.es', kind: 'other', label: null },
    ]);
    assert.deepEqual(fields.urls, [{ value: 'https://x.es', kind: 'work', label: null }]);
  });

  it('lee fotos base64 2.1/3.0, URI https y rechaza otras', () => {
    const base = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'PHOTO;ENCODING=b;TYPE=JPEG:AAAA',
      ' BBBB',
      'END:VCARD',
    ].join('\r\n');
    assert.equal(readCard(base).photo, 'data:image/jpeg;base64,AAAABBBB');

    const v21 = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN:Ana',
      'PHOTO;ENCODING=BASE64;TYPE=PNG:CCCC',
      'END:VCARD',
    ].join('\r\n');
    assert.equal(readCard(v21).photo, 'data:image/png;base64,CCCC');

    const v4 = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ana',
      'PHOTO:https://example.es/foto.jpg',
      'END:VCARD',
    ].join('\r\n');
    assert.equal(readCard(v4).photo, 'https://example.es/foto.jpg');

    const bad = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ana',
      'PHOTO:http://example.es/foto.jpg',
      'END:VCARD',
    ].join('\r\n');
    assert.equal(readCard(bad).photo, null);
  });

  it('detecta tarjeta de grupo con KIND y X-ADDRESSBOOKSERVER-KIND', () => {
    const a = readCard('BEGIN:VCARD\r\nVERSION:4.0\r\nKIND:group\r\nFN:Equipo\r\nEND:VCARD\r\n');
    const b = readCard(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nX-ADDRESSBOOKSERVER-KIND:group\r\nFN:Equipo\r\nEND:VCARD\r\n',
    );
    assert.equal(a.isGroup, true);
    assert.equal(b.isGroup, true);
    assert.equal(readCard('BEGIN:VCARD\r\nFN:Ana\r\nEND:VCARD').isGroup, false);
  });

  it('parsea cumpleaños en todos los formatos', () => {
    const withBday = (bday: string): unknown => readCard(
      `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ana\r\nBDAY:${bday}\r\nEND:VCARD\r\n`,
    ).fields.birthday;
    assert.deepEqual(withBday('19850412'), { year: 1985, month: 4, day: 12 });
    assert.deepEqual(withBday('1985-04-12'), { year: 1985, month: 4, day: 12 });
    assert.deepEqual(withBday('1985-04-12T10:30:00Z'), { year: 1985, month: 4, day: 12 });
    assert.deepEqual(withBday('1985-04-12 10:30:00'), { year: 1985, month: 4, day: 12 });
    assert.deepEqual(withBday('--0412'), { year: null, month: 4, day: 12 });
    assert.deepEqual(withBday('--04-12'), { year: null, month: 4, day: 12 });
  });

  it('pliega a 75 octetos sin partir UTF-8 y sin BOM', () => {
    const fields = contact({
      displayName: '😀'.repeat(60),
      notes: 'á'.repeat(120),
    });
    const card = createCard('u', fields);
    assert.equal(card.startsWith('\uFEFF'), false);
    assert.ok(card.endsWith('\r\n'));
    for (const line of card.split('\r\n')) {
      assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `línea demasiado larga: ${line}`);
    }
    assert.deepEqual(readCard(card).fields, fields);
  });

  it('en listas, un elemento que no cambia conserva su línea con todos sus parámetros', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'EMAIL;TYPE=INTERNET;PREF;X-RARO=1:uno@x.es',
      'EMAIL;TYPE=WORK:dos@x.es',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      emails: [
        { value: 'uno@x.es', kind: 'other', label: null },
        { value: 'tres@x.es', kind: 'work', label: null },
      ],
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('EMAIL;TYPE=INTERNET;PREF;X-RARO=1:uno@x.es'));
    assert.deepEqual(readCard(patched).fields.emails, after.emails);
  });

  it('al quitar un elemento con grupo quita también su X-ABLabel', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'item1.EMAIL:uno@x.es',
      'item1.X-ABLabel:Estudio',
      'EMAIL;TYPE=HOME:dos@x.es',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      emails: [{ value: 'dos@x.es', kind: 'home', label: null }],
    };
    const patched = patchCard(card, before, after);
    assert.equal(patched.includes('X-ABLabel'), false);
    assert.equal(patched.includes('Estudio'), false);
    assert.deepEqual(readCard(patched).fields.emails, after.emails);
  });

  it('conserva apartado y complemento de ADR y unidades extra de ORG al modificar', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'ORG:ACME;Ventas;Unidad extra',
      'ADR;TYPE=WORK:AP 12;Edificio B;Calle Vieja;Madrid;Madrid;28001;España',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      department: 'Compras',
      addresses: [
        {
          ...before.addresses[0]!,
          street: 'Calle Nueva',
        },
      ],
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('ORG:ACME;Compras;Unidad extra'));
    assert.ok(patched.includes('ADR;TYPE=WORK:AP 12;Edificio B;Calle Nueva;Madrid;Madrid;28001;España'));
    const read = readCard(patched).fields;
    assert.equal(read.department, 'Compras');
    assert.equal(read.addresses[0]!.street, 'Calle Nueva');
  });

  it('patchCard con cambios en lista y etiqueta custom mantiene la versión de la tarjeta', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'TEL;TYPE=CELL:+34 600',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      phones: [{ value: '+34 600', kind: 'custom', label: 'Móvil raro' }],
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('VERSION:3.0'));
    assert.deepEqual(readCard(patched).fields.phones, after.phones);
  });

  it('lee parámetros en listas, comillas y tipos repetidos', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'TEL;TYPE="WORK,CELL";TYPE=VOICE:+34 600',
      'EMAIL;TYPE=HOME,INTERNET:ana@x.es',
      'END:VCARD',
    ].join('\r\n');
    const fields = readCard(card).fields;
    assert.equal(fields.phones[0]!.kind, 'mobile');
    assert.equal(fields.emails[0]!.kind, 'home');
  });

  it('soporta 2.1 con parámetros sin igual y foto en líneas plegadas', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN:Ana',
      'TEL;WORK;VOICE:91 000 00 00',
      'END:VCARD',
    ].join('\r\n');
    assert.deepEqual(readCard(card).fields.phones, [
      { value: '91 000 00 00', kind: 'work', label: null },
    ]);
  });

  it('splitCards usa trimEnd: no acepta BEGIN indentado y sí espacios finales', () => {
    assert.equal(splitCards(' BEGIN:VCARD\r\nEND:VCARD\r\n').length, 0);
    assert.equal(splitCards('BEGIN:VCARD   \r\nEND:VCARD   \r\n').length, 1);
  });

  it('TEL con VALUE=uri quita el prefijo tel:', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ana',
      'TEL;VALUE=uri:tel:+34-600',
      'END:VCARD',
      '',
    ].join('\r\n');
    assert.deepEqual(readCard(card).fields.phones, [
      { value: '+34-600', kind: 'other', label: null },
    ]);
  });

  it('foto con coma escapada en base64 se devuelve sin la barra', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ana',
      'PHOTO:data:image/jpeg;base64\\,AAAA',
      'END:VCARD',
      '',
    ].join('\r\n');
    assert.equal(readCard(card).photo, 'data:image/jpeg;base64,AAAA');
  });
});

describe('correcciones del revisor', () => {
  it('borrar la primera dirección y editar la segunda conserva el origen de la segunda', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'ADR;TYPE=HOME:AP1;EXT1;Calle Uno;Madrid;Madrid;28001;España',
      'X-ENTRE:queda',
      'ADR;TYPE=WORK:AP2;EXT2;Calle Dos;Bilbao;Bizkaia;48001;España',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      addresses: [{ ...before.addresses[1]!, street: 'Calle Nueva' }],
    };
    const patched = patchCard(card, before, after);
    const expected = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'X-ENTRE:queda',
      'ADR;TYPE=WORK:AP2;EXT2;Calle Nueva;Bilbao;Bizkaia;48001;España',
      'END:VCARD',
      '',
    ].join('\r\n');
    assert.equal(patched, expected);

    const newAddress = {
      street: 'Calle Tres',
      city: 'Sevilla',
      region: 'Sevilla',
      postalCode: '41001',
      country: 'España',
      kind: 'other' as const,
      label: null,
    };
    const withNew: ContactFields = {
      ...before,
      addresses: [{ ...before.addresses[1]!, street: 'Calle Nueva' }, newAddress],
    };
    const added = patchCard(card, before, withNew);
    assert.ok(added.includes('ADR:;;Calle Tres;Sevilla;Sevilla;41001;España'));
    assert.deepEqual(readCard(added).fields.addresses, withNew.addresses);
  });

  it('reescribe solo la propiedad leída cuando hay FN, NOTA, ORG o TITLE repetidos', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN;ALTID=1;LANGUAGE=es:Ana',
      'FN;ALTID=2;LANGUAGE=en:Ann',
      'NOTE;LANGUAGE=es:Nota uno',
      'NOTE;LANGUAGE=en:Nota dos',
      'ORG:ACME;Ventas',
      'ORG:ACME2;Compras',
      'TITLE:Jefa',
      'TITLE:Directora',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      displayName: 'Ann Smith',
      notes: 'Nota nueva',
      company: 'Nueva',
      department: 'I+D',
      jobTitle: 'CEO',
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('FN;ALTID=1;LANGUAGE=es:Ana'));
    assert.ok(patched.includes('FN;ALTID=2;LANGUAGE=en:Ann Smith'));
    assert.ok(patched.includes('NOTE;LANGUAGE=es:Nota uno'));
    assert.ok(patched.includes('NOTE;LANGUAGE=en:Nota nueva'));
    assert.ok(patched.includes('ORG:ACME;Ventas'));
    assert.ok(patched.includes('ORG:Nueva;I+D'));
    assert.ok(patched.includes('TITLE:Jefa'));
    assert.ok(patched.includes('TITLE:CEO'));
    assert.deepEqual(readCard(patched).fields, after);
  });

  it('conserva crudos los componentes de N, ORG y ADR que no se editan', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:María,José;Dr.,Prof.;Segundo;Sr.;',
      'ORG:ACME, S.L.;Ventas, Norte;Unidad, Extra',
      'ADR;TYPE=WORK:AP;EXT;Calle, 1;Ciudad, X;Región;CP;País',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      givenName: 'Ana',
      department: 'Compras',
      addresses: [{ ...before.addresses[0]!, street: 'Calle 2' }],
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('N:María,José;Ana;Segundo;Sr.;'));
    assert.ok(patched.includes('ORG:ACME, S.L.;Compras;Unidad, Extra'));
    assert.ok(patched.includes('ADR;TYPE=WORK:AP;EXT;Calle 2;Ciudad, X;Región;CP;País'));
    assert.equal(patched.includes('María\\,José'), false);
  });

  it('en 2.1 escribe texto con QUOTED-PRINTABLE y CHARSET=UTF-8', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN:Viejo',
      'NOTE:Vieja',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      displayName: 'Peña Íñigo',
      notes: 'Línea 1\nLínea 2 😀',
      jobTitle: 'Jefe',
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('QUOTED-PRINTABLE'));
    assert.ok(patched.includes('CHARSET=UTF-8'));
    assert.ok(patched.includes('=C3=B1'));
    assert.equal(patched.includes('\\n'), false);
    const read = readCard(patched).fields;
    assert.equal(read.displayName, 'Peña Íñigo');
    assert.equal(read.notes, 'Línea 1\nLínea 2 😀');
    assert.equal(read.jobTitle, 'Jefe');
  });

  it('N es obligatorio: createCard vacío y patchCard sin nombre usan N:;;;;', () => {
    const empty = createCard('u', emptyFields());
    assert.ok(empty.includes('\r\nN:;;;;\r\n'));
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:Peña;Ana;;;',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = { ...before, givenName: '', familyName: '' };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('N:;;;;'));
  });

  it('patchCard lanza VCardError sin BEGIN o END', () => {
    const fields = contact({ displayName: 'Ana' });
    assert.throws(
      () => patchCard('VERSION:3.0\r\nFN:Ana\r\nEND:VCARD\r\n', fields, fields),
      (error: unknown) => error instanceof VCardError && /tarjeta/i.test(error.message),
    );
  });

  it('editar un valor conserva cabecera, parámetros y grupo si la etiqueta no cambia', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'TEL;TYPE=WORK,FAX;TYPE=PREF:+34 600',
      'item1.TEL;TYPE=CELL:+34 611',
      'item1.X-ABLabel:Estudio',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const after: ContactFields = {
      ...before,
      phones: [
        { value: '+34 601', kind: 'work', label: null },
        { value: '+34 612', kind: 'custom', label: 'Estudio' },
      ],
    };
    const patched = patchCard(card, before, after);
    assert.ok(patched.includes('TEL;TYPE=WORK,FAX;TYPE=PREF:+34 601'));
    assert.ok(patched.includes('item1.TEL;TYPE=CELL:+34 612'));
    assert.ok(patched.includes('item1.X-ABLabel:Estudio'));
    assert.deepEqual(readCard(patched).fields.phones, after.phones);
  });

  it('X-ABLabel compartido por TEL y EMAIL no se borra y con dos TEL aparece una vez', () => {
    const shared = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'item1.TEL;TYPE=CELL:+34 600',
      'item1.EMAIL:ana@x.es',
      'item1.X-ABLabel:Estudio',
      'END:VCARD',
      '',
    ].join('\r\n');
    const sharedBefore = readCard(shared).fields;
    const sharedAfter: ContactFields = { ...sharedBefore, phones: [] };
    const sharedPatched = patchCard(shared, sharedBefore, sharedAfter);
    assert.ok(sharedPatched.includes('item1.X-ABLabel:Estudio'));
    assert.deepEqual(readCard(sharedPatched).fields.emails, sharedBefore.emails);

    const twoPhones = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'item1.TEL:+34 600',
      'item1.TEL:+34 611',
      'item1.X-ABLabel:Estudio',
      'END:VCARD',
      '',
    ].join('\r\n');
    const twoBefore = readCard(twoPhones).fields;
    const twoAfter: ContactFields = {
      ...twoBefore,
      phones: [
        twoBefore.phones[0]!,
        { ...twoBefore.phones[1]!, value: '+34 622' },
      ],
    };
    const twoPatched = patchCard(twoPhones, twoBefore, twoAfter);
    const labelCount = twoPatched.split('item1.X-ABLabel:Estudio').length - 1;
    assert.equal(labelCount, 1);
    assert.equal(twoPatched.includes('+34 622'), true);
    assert.deepEqual(readCard(twoPatched).fields.phones, twoAfter.phones);
  });

  it('en 4.0 escribe BDAY sin guiones', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ana',
      'BDAY:1985-04-12',
      'END:VCARD',
      '',
    ].join('\r\n');
    const before = readCard(card).fields;
    const withYear: ContactFields = {
      ...before,
      birthday: { year: 1985, month: 4, day: 13 },
    };
    assert.ok(patchCard(card, before, withYear).includes('BDAY:19850413'));
    const withoutYear: ContactFields = {
      ...before,
      birthday: { year: null, month: 4, day: 13 },
    };
    assert.ok(patchCard(card, before, withoutYear).includes('BDAY:--0413'));
  });
});

const vcf = (version: string, ...lines: string[]): string =>
  ['BEGIN:VCARD', `VERSION:${version}`, ...lines, 'END:VCARD', ''].join('\r\n');

/** Aplica un cambio, comprueba que se relee tal cual y devuelve la tarjeta. */
function patch(card: string, change: Partial<ContactFields>): string {
  const before = readCard(card).fields;
  const after: ContactFields = { ...before, ...change };
  const patched = patchCard(card, before, after);
  assert.deepEqual(readCard(patched).fields, after);
  return patched;
}

describe('pérdidas de datos en patchCard', () => {
  it('B1: en 2.1, al cambiar de codificación recodifica los componentes no editados', () => {
    const card = vcf(
      '2.1',
      'N;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Pe=F1a;Ana',
      'ORG;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Compa=F1=EDa;Ventas',
      'ADR;HOME;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:;;Ca=F1ada;Le=F3n;;;',
    );
    const read = readCard(card).fields;
    const patched = patch(card, {
      givenName: '😀',
      department: '€',
      addresses: [{ ...read.addresses[0]!, city: '€' }],
    });
    assert.equal(patched.includes('ISO-8859-1'), false);
  });

  it('B1: si el texto cabe en ISO-8859-1, mantiene la cabecera y los crudos', () => {
    const card = vcf('2.1', 'N;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Pe=F1a;Ana');
    const patched = patch(card, { givenName: 'Iñés' });
    assert.ok(patched.includes('N;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:Pe=F1a;I=F1=E9s\r\n'));
  });

  it('B1: una línea 2.1 sin codificar pasa a quoted-printable con todos sus componentes', () => {
    const patched = patch(vcf('2.1', 'N:Peña;Ana'), { givenName: 'José' });
    assert.ok(patched.includes('N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Pe=C3=B1a;Jos=C3=A9\r\n'));
  });

  for (const version of ['3.0', '4.0']) {
    it(`B2: en ${version} con cabecera quoted-printable codifica como quoted-printable`, () => {
      const card = vcf(
        version,
        'NOTE;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:vieja',
        'ORG;ENCODING=QUOTED-PRINTABLE:ACME;Ventas',
        'CATEGORIES;ENCODING=QUOTED-PRINTABLE:Uno',
      );
      patch(card, { notes: 'a, b; c=20d\ne', department: 'x=20, y', groups: ['Uno', 'a=20, b'] });
    });
  }

  for (const [name, field] of [['TEL', 'phones'], ['EMAIL', 'emails'], ['URL', 'urls']] as const) {
    it(`B3: ${name}, quitar o reordenar no da a un elemento la línea de otro`, () => {
      const a = `${name};TYPE=HOME;X-A=1:aaa`;
      const b = `${name};TYPE=HOME;X-B=1:bbb`;
      const card = vcf('3.0', a, b);
      const [first, second] = readCard(card).fields[field];
      assert.equal(patch(card, { [field]: [second!, first!] }), vcf('3.0', b, a));
      const added = patch(card, { [field]: [second!, { value: 'ccc', kind: 'work', label: null }] });
      assert.ok(added.includes(b));
      assert.equal(added.includes('bbb\r\n'), true);
      assert.equal(added.includes('X-B=1:ccc'), false);
    });
  }

  it('B3: ADR, quitar y añadir o reordenar conserva la línea de cada dirección', () => {
    const a = 'ADR;TYPE=HOME:AP1;;Uno;Madrid;;;';
    const b = 'ADR;TYPE=HOME:AP2;;Dos;Madrid;;;';
    const card = vcf('3.0', a, b);
    const [first, second] = readCard(card).fields.addresses;
    assert.equal(patch(card, { addresses: [second!, first!] }), vcf('3.0', b, a));
    const added = patch(card, { addresses: [second!, { ...first!, street: 'Tres', city: 'Soria' }] });
    assert.ok(added.includes(b));
  });
});

describe('conservación de líneas al editar', () => {
  it('TEL con VALUE=uri repone el prefijo tel:', () => {
    const card = vcf('4.0', 'TEL;VALUE=uri;TYPE=cell:tel:+34-600');
    const patched = patch(card, { phones: [{ value: '+34-611', kind: 'mobile', label: null }] });
    assert.ok(patched.includes('TEL;VALUE=uri;TYPE=cell:tel:+34-611\r\n'));
  });

  it('cambiar solo la etiqueta conserva los demás parámetros', () => {
    const card = vcf('3.0', 'TEL;TYPE=HOME,FAX;TYPE=PREF;X-RARO=1:600');
    const work = patch(card, { phones: [{ value: '600', kind: 'work', label: null }] });
    assert.ok(work.includes('TEL;TYPE=FAX;TYPE=PREF;X-RARO=1;TYPE=WORK:600\r\n'));
    const custom = patch(card, { phones: [{ value: '600', kind: 'custom', label: 'Faro' }] });
    assert.ok(custom.includes('item1.TEL;TYPE=FAX;TYPE=PREF;X-RARO=1:600\r\nitem1.X-ABLabel:Faro\r\n'));
    const old = patch(vcf('2.1', 'TEL;HOME;FAX:600'), { phones: [{ value: '600', kind: 'mobile', label: null }] });
    assert.ok(old.includes('TEL;FAX;CELL:600\r\n'));
  });

  it('de etiqueta propia a normal quita la X-ABLabel y mantiene X-ABADR', () => {
    const card = vcf('3.0', 'item1.ADR:;;Uno;;;;', 'item1.X-ABADR:es', 'item1.X-ABLabel:Finca');
    const read = readCard(card).fields;
    const patched = patch(card, { addresses: [{ ...read.addresses[0]!, kind: 'home', label: null }] });
    assert.equal(patched, vcf('3.0', 'item1.ADR;TYPE=HOME:;;Uno;;;;', 'item1.X-ABADR:es'));
  });

  it('en 2.1 el quoted-printable se parte con = final', () => {
    const notes = 'palabra ñ '.repeat(20);
    const patched = patch(vcf('2.1', 'NOTE:x'), { notes });
    const lines = patched.split('\r\n').slice(2, -2);
    assert.ok(lines.length > 3);
    for (const [index, line] of lines.entries()) {
      assert.ok(Buffer.byteLength(line, 'utf8') <= 75, line);
      assert.equal(line.endsWith('='), index < lines.length - 1, line);
    }
  });

  it('una continuación quoted-printable que empieza por espacio no es plegado', () => {
    const card = vcf('2.1', 'NOTE;ENCODING=QUOTED-PRINTABLE:Hola=', ' mundo');
    assert.equal(readCard(card).fields.notes, 'Hola mundo');
  });

  it('una edición no borra etiquetas huérfanas previas', () => {
    const card = vcf('3.0', 'item9.X-ABLabel:Suelta', 'TITLE:a', 'EMAIL:a@x.es');
    assert.ok(patch(card, { jobTitle: 'b', emails: [] }).includes('item9.X-ABLabel:Suelta'));
  });

  it('al quitar un elemento se van las líneas de su grupo solo si nadie más lo usa', () => {
    const alone = vcf('3.0', 'item1.ADR:;;Uno;;;;', 'item1.X-ABADR:es', 'item1.X-ABLabel:Finca');
    assert.equal(patch(alone, { addresses: [] }), vcf('3.0'));
    const shared = vcf('3.0', 'item1.ADR:;;Uno;;;;', 'item1.X-ABADR:es', 'item1.X-OTRA:1');
    assert.equal(patch(shared, { addresses: [] }), vcf('3.0', 'item1.X-ABADR:es', 'item1.X-OTRA:1'));
  });

  it('borrar el cumpleaños quita la línea', () => {
    const card = vcf('3.0', 'BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-12');
    assert.equal(patch(card, { birthday: null }), vcf('3.0'));
  });

  it('con AGENT anidado en 2.1 inserta antes del último END y no toca el anidado', () => {
    const agent = ['AGENT:', 'BEGIN:VCARD', 'VERSION:2.1', 'TITLE:Secretario', 'END:VCARD'];
    const card = vcf('2.1', ...agent);
    assert.equal(readCard(card).fields.jobTitle, '');
    const patched = patch(card, { jobTitle: 'Jefe' });
    assert.ok(patched.startsWith(vcf('2.1', ...agent).slice(0, -'END:VCARD\r\n'.length)));
    assert.ok(patched.endsWith('QUOTED-PRINTABLE:Jefe\r\nEND:VCARD\r\n'));
  });
});

// --- Casos aleatorios ---

type ListField = 'emails' | 'phones' | 'urls' | 'addresses';
interface Block { text: string; field: string }

function randomSource(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function randomCases(version: string, seed: number, rounds: number): void {
  const random = randomSource(seed);
  const int = (n: number): number => Math.floor(random() * n);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]!;
  const chars = ['a', 'b', 'Z', '7', ' ', 'ñ', 'é', ',', ';', '=', '\\', '\n', '😀', '=20', ':'];
  const word = (): string => Array.from({ length: 1 + int(random() < 0.1 ? 60 : 8) }, () => pick(chars)).join('');
  const text = (): string => word().trim() || 'x';
  const labelled = (kind = pick(['home', 'work', 'mobile', 'other', 'custom'] as const)) =>
    ({ kind, label: kind === 'custom' ? text() : null });
  const item = (field: ListField): any => (field === 'addresses'
    ? { street: word(), city: word(), region: pick(['', word()]), postalCode: '28001', country: word(), ...labelled() }
    : { value: text(), ...labelled() });

  const qp = (value: string, charset: 'utf8' | 'latin1'): string =>
    [...Buffer.from(value, charset)].map((b) => (/[A-Za-z0-9 ]/.test(String.fromCharCode(b))
      ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`)).join('');
  const escape = (value: string): string => value.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');

  /** Línea con una codificación al azar válida para sus textos. */
  const line = (head: string, texts: string[], separator = ';'): string => {
    const all = texts.join('');
    const codecs = ['qp-utf8'];
    if (/^[\x00-\x7f\xa0-\xff]*$/.test(all)) codecs.push('qp-latin1');
    if (version !== '2.1') codecs.push('plain', 'plain', 'plain');
    else if (/^[A-Za-z0-9 .@+:-]*$/.test(all)) codecs.push('plain', 'plain');
    const codec = pick(codecs);
    if (codec === 'plain') {
      const raw = `${head}:${texts.map((t) => (version === '2.1' ? t : escape(t))).join(separator)}`;
      return raw.replace(/.{30}(?=.)/gu, '$&\r\n ');
    }
    const latin = codec === 'qp-latin1';
    const full = `${head};CHARSET=${latin ? 'ISO-8859-1' : 'UTF-8'};ENCODING=QUOTED-PRINTABLE`;
    return `${full}:${texts.map((t) => qp(t, latin ? 'latin1' : 'utf8')).join(separator)}`;
  };

  for (let round = 0; round < rounds; round++) {
    const blocks: Block[] = [];
    let groups = 0;
    const add = (field: string, block: string): void => { blocks.push({ field, text: `${block}\r\n` }); };
    add('', 'X-UNO:a\\, b');
    add('displayName', line('FN', [text()]));
    add('names', line('N', [word(), word(), 'Segundo', 'Sr', '']));
    add('org', line('ORG', [word(), word(), 'Unidad']));
    add('nickname', line('NICKNAME', [text()]));
    add('jobTitle', line('TITLE', [text()]));
    add('notes', line('NOTE', [word()]));
    add('', 'PHOTO;ENCODING=b;TYPE=JPEG:AAAA\r\n BBBB');
    add('groups', line('CATEGORIES', ['Uno', 'Dos'], ','));
    add('birthday', 'BDAY:1985-04-12');
    for (const [field, name] of [['emails', 'EMAIL'], ['phones', 'TEL'], ['urls', 'URL'], ['addresses', 'ADR']] as const) {
      for (let n = int(4); n > 0; n--) {
        const value = item(field);
        const custom = value.kind === 'custom';
        const group = custom || random() < 0.2 ? `item${++groups}.` : '';
        const type = custom || value.kind === 'other' ? '' : `;TYPE=${value.kind === 'mobile' ? 'CELL' : value.kind.toUpperCase()}`;
        const texts = field === 'addresses'
          ? ['AP', '', value.street, value.city, value.region, value.postalCode, value.country]
          : [value.value];
        add(field, line(`${group}${name}${type};X-N=${n}`, texts));
        if (custom) add(field, line(`${group}X-ABLabel`, [value.label]));
        if (group !== '' && field === 'addresses') add(field, `${group}X-ABADR:es`);
        add('', `X-ENTRE:${groups}-${n}-${field}`);
      }
    }
    const card = `BEGIN:VCARD\r\nVERSION:${version}\r\n${blocks.map((b) => b.text).join('')}END:VCARD\r\n`;
    const before = readCard(card).fields;
    const after = structuredClone(before);
    const field = pick(['displayName', 'givenName', 'familyName', 'company', 'department', 'nickname',
      'jobTitle', 'notes', 'groups', 'birthday', 'emails', 'phones', 'urls', 'addresses'] as const);
    if (field === 'emails' || field === 'phones' || field === 'urls' || field === 'addresses') {
      const list: any[] = after[field];
      const action = list.length === 0 ? 'add' : pick(['add', 'remove', 'value', 'label', 'reorder']);
      if (action === 'add') list.splice(int(list.length + 1), 0, item(field));
      if (action === 'remove') list.splice(int(list.length), 1);
      if (action === 'reorder') list.push(list.shift());
      if (action === 'label') Object.assign(pick(list), labelled());
      if (action === 'value') pick(list)[field === 'addresses' ? 'city' : 'value'] = text();
    } else if (field === 'groups') after.groups = pick([[], ['Dos', 'Tres, ñ'], ['Uno', 'Dos', 'a;b']]);
    else if (field === 'birthday') after.birthday = pick([null, { year: null, month: 1, day: 2 }]);
    else after[field] = text();

    const patched = patchCard(card, before, after);
    const context = `semilla ${seed}, ronda ${round}, ${field}\n${card}\n---\n${patched}`;
    assert.deepEqual(readCard(patched).fields, after, context);
    const edited = field === 'givenName' || field === 'familyName' ? 'names'
      : field === 'company' || field === 'department' ? 'org' : field;
    let position = 0;
    for (const block of blocks) {
      // Al reordenar o reetiquetar, las líneas de la lista editada pueden moverse o cambiar.
      if (block.field === edited) continue;
      const found = patched.indexOf(block.text, position);
      assert.notEqual(found, -1, `${block.text}\n${context}`);
      position = found + block.text.length;
    }
  }
}

describe('casos aleatorios: editar un campo no altera los demás', () => {
  for (const [version, seed] of [['2.1', 21], ['3.0', 30], ['4.0', 40]] as const) {
    it(`vCard ${version}`, () => randomCases(version, seed, 700));
  }
});
