import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cardDavSource } from '../src/carddav/index.ts';
import { emptyFields, SourceError } from '../src/index.ts';
import type { ContactFields, HttpFn, HttpRequest, HttpResponse, RemoteBook } from '../src/index.ts';
import { readCard } from '../src/vcard/index.ts';

const auth = async (): Promise<string> => 'Bearer token-secreto';

const BOOK_URL = 'https://dav.example/book/';

const book: RemoteBook = {
  remoteId: BOOK_URL,
  name: 'Contactos',
  capabilities: {
    readOnly: false,
    fields: [],
    maxEmails: null,
    emailLabels: true,
    phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
    customLabels: true,
    birthdayWithoutYear: true,
  },
};

function makeHttp(handler: (req: HttpRequest, calls: HttpRequest[]) => HttpResponse | Promise<HttpResponse>): {
  http: HttpFn;
  calls: HttpRequest[];
} {
  const calls: HttpRequest[] = [];
  const http: HttpFn = async (req) => {
    calls.push(req);
    return handler(req, calls);
  };
  return { http, calls };
}

function xmlResponse(status: number, body: string, headers: Record<string, string> = {}): HttpResponse {
  return { status, headers: { 'content-type': 'application/xml; charset=utf-8', ...headers }, body };
}

function multistatus(responses: string): string {
  return '<?xml version="1.0" encoding="utf-8"?>'
    + '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav">'
    + responses
    + '</d:multistatus>';
}

function davResponse(href: string, props: string, status = '200 OK'): string {
  return `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop>`
    + `<d:status>HTTP/1.1 ${status}</d:status></d:propstat></d:response>`;
}

function cardData(etag: string, card: string): string {
  return `<d:getetag>"${etag}"</d:getetag>`
    + `<c:address-data><![CDATA[${card}]]></c:address-data>`;
}

function contactCard(uid: string, fn: string, extra: string[] = []): string {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `UID:${uid}`,
    `FN:${fn}`,
    ...extra,
    'END:VCARD',
    '',
  ].join('\r\n');
}

function fieldsWith(extra: Partial<ContactFields>): ContactFields {
  return { ...emptyFields(), ...extra };
}

async function caught(promise: Promise<unknown>): Promise<SourceError> {
  try {
    await promise;
  } catch (error) {
    assert.equal(error instanceof SourceError, true, `se esperaba SourceError y llegó ${String(error)}`);
    return error as SourceError;
  }
  assert.fail('se esperaba una excepción SourceError');
}

describe('source-carddav', () => {
  it('1. iCloud: raíz → principal en p42-contacts → una libreta y Authorization entre subdominios', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PROPFIND' && req.url === 'https://caldav.icloud.com/') {
        return xmlResponse(207, multistatus(davResponse(
          '/',
          '<d:resourcetype><d:collection/></d:resourcetype>'
          + '<d:current-user-principal><d:href>https://p42-contacts.icloud.com/123/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.method === 'PROPFIND' && req.url === 'https://p42-contacts.icloud.com/123/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/123/principal/',
          '<c:addressbook-home-set><d:href>/123/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.method === 'PROPFIND' && req.url === 'https://p42-contacts.icloud.com/123/') {
        return xmlResponse(207, multistatus(
          davResponse(
            '/123/',
            '<d:resourcetype><d:collection/></d:resourcetype><d:displayname>Inicio</d:displayname>',
          )
          + davResponse(
            '/123/contacts/',
            '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype>'
            + '<d:displayname>Contactos</d:displayname>'
            + '<d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set>',
          ),
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, 'https://caldav.icloud.com/', auth, () => 'uid-1');
    const books = await source.listBooks();
    assert.equal(books.length, 1);
    assert.equal(books[0]!.remoteId, 'https://p42-contacts.icloud.com/123/contacts/');
    assert.equal(books[0]!.name, 'Contactos');
    assert.equal(books[0]!.capabilities.readOnly, false);
    assert.equal(books[0]!.capabilities.maxEmails, null);
    assert.equal(calls.length, 3);
    for (const req of calls) {
      assert.equal(req.headers.authorization, 'Bearer token-secreto');
    }
  });

  it('1b. una redirección a otro host lanza protocol y no recibe Authorization', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PROPFIND' && req.url === 'https://caldav.icloud.com/') {
        return { status: 301, headers: { location: 'https://otro.example/contacts/' }, body: '' };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, 'https://caldav.icloud.com/', auth, () => 'uid-1');
    const error = await caught(source.listBooks());
    assert.equal(error.kind, 'protocol');
    assert.equal(calls.some((req) => req.url.includes('otro.example')), false);
  });

  it('2. un PUT con 412 da conflict', async () => {
    const raw = contactCard('a', 'Ana');
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PUT') return { status: 412, headers: {}, body: '' };
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const current = {
      remoteId: `${BOOK_URL}a.vcf`,
      version: 'e1',
      raw,
      fields: readCard(raw).fields,
      photo: null,
    };
    const error = await caught(source.update(book, current, fieldsWith({ ...current.fields, notes: 'nuevo' })));
    assert.equal(error.kind, 'conflict');
    assert.equal(error.status, 412);
    assert.equal(calls.length, 1);
  });

  it('2b. editar un teléfono envía el resto de la tarjeta intacto con If-Match', async () => {
    const original = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'UID:a',
      'FN:Ana',
      'N:Peña;Ana;;;',
      'EMAIL;TYPE=WORK:ana@example.es',
      'TEL;TYPE=CELL:+34 600 00 00 00',
      'X-DESCONOCIDA;FOO=BAR:valor raro',
      'PHOTO;ENCODING=b;TYPE=JPEG:AAAA',
      ' BBBB',
      ' CCCC',
      'END:VCARD',
      '',
    ].join('\r\n');
    const cardUrl = `${BOOK_URL}a.vcf`;
    let uploaded = '';
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PUT' && req.url === cardUrl) {
        assert.equal(req.headers['if-match'], '"e1"');
        uploaded = req.body ?? '';
        return { status: 204, headers: { etag: '"e2"' }, body: '' };
      }
      if (req.method === 'GET' && req.url === cardUrl) {
        return { status: 200, headers: { etag: '"e2"' }, body: uploaded };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const before = readCard(original);
    const nextFields: ContactFields = {
      ...before.fields,
      phones: [{ value: '+34 611 11 11 11', kind: 'mobile', label: null }],
    };
    const result = await source.update(
      book,
      { remoteId: cardUrl, version: 'e1', raw: original, fields: before.fields, photo: before.photo },
      nextFields,
    );
    assert.equal(result.version, 'e2');
    assert.equal(result.fields.phones[0]!.value, '+34 611 11 11 11');
    assert.equal(result.remoteId, cardUrl);
    assert.equal(calls.length, 2);
    for (const line of [
      'N:Peña;Ana;;;',
      'EMAIL;TYPE=WORK:ana@example.es',
      'X-DESCONOCIDA;FOO=BAR:valor raro',
      'PHOTO;ENCODING=b;TYPE=JPEG:AAAA',
      ' BBBB',
      ' CCCC',
    ]) {
      assert.ok(uploaded.includes(line), `falta línea intacta: ${line}`);
    }
    assert.ok(uploaded.includes('TEL;TYPE=CELL:+34 611 11 11 11'));
    assert.equal(uploaded.includes('+34 600 00 00 00'), false);
  });

  it('3. de tres tarjetas, una rota y una de grupo → se devuelve una y se avisa sin contenido', async () => {
    const good = contactCard('one', 'Ana', ['EMAIL;TYPE=WORK:ana@example.es']);
    const broken = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Rota',
      'X-SECRETO:CONTENIDO-SECRETO-ROTA',
    ].join('\r\n');
    const group = contactCard('team', 'Equipo', ['KIND:group']);
    const { http } = makeHttp((req) => {
      if (req.method === 'REPORT' && req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(
          davResponse('/book/one.vcf', cardData('e-one', good))
          + davResponse('/book/broken.vcf', cardData('e-broken', broken))
          + davResponse('/book/team.vcf', cardData('e-team', group)),
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    };
    let result;
    try {
      result = await source.fetch(book, [
        `${BOOK_URL}one.vcf`,
        `${BOOK_URL}broken.vcf`,
        `${BOOK_URL}team.vcf`,
      ]);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(result.length, 1);
    assert.equal(result[0]!.remoteId, `${BOOK_URL}one.vcf`);
    assert.equal(result[0]!.version, 'e-one');
    assert.equal(result[0]!.fields.displayName, 'Ana');
    assert.equal(result[0]!.fields.emails[0]!.value, 'ana@example.es');
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0]!.includes('broken.vcf'));
    assert.equal(warnings[0]!.includes('CONTENIDO-SECRETO-ROTA'), false);
  });

  it('3b. multiget sin respuesta para una tarjeta pedida lanza en vez de dar lista corta', async () => {
    const good = contactCard('one', 'Ana');
    const { http } = makeHttp(() => xmlResponse(207, multistatus(
      davResponse('/book/one.vcf', cardData('e-one', good)),
    )));
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.fetch(book, [`${BOOK_URL}one.vcf`, `${BOOK_URL}gone.vcf`]));
    assert.equal(error.kind, 'protocol');
    assert.ok(error.message.includes('gone.vcf'));
  });

  it('4. un error del servidor en una tarjeta de multiget lanza', async () => {
    const good = contactCard('one', 'Ana');
    const failures: Array<[string, string]> = [
      ['<d:status>HTTP/1.1 403 Forbidden</d:status>', 'forbidden'],
      ['<d:status>HTTP/1.1 429 Too Many Requests</d:status>', 'rateLimit'],
      ['<d:status>HTTP/1.1 503 Service Unavailable</d:status>', 'server'],
      ['<d:status>HTTP/1.1 507 Insufficient Storage</d:status>', 'server'],
      [
        '<d:propstat><d:prop><d:getetag>"e"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>'
        + '<d:propstat><d:prop><c:address-data/></d:prop><d:status>HTTP/1.1 500 Error</d:status></d:propstat>',
        'server',
      ],
    ];
    for (const [failure, kind] of failures) {
      const { http } = makeHttp(() => xmlResponse(207, multistatus(
        davResponse('/book/one.vcf', cardData('e-one', good))
        + `<d:response><d:href>/book/bad.vcf</d:href>${failure}</d:response>`,
      )));
      const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
      const error = await caught(source.fetch(book, [`${BOOK_URL}one.vcf`, `${BOOK_URL}bad.vcf`]));
      assert.equal(error.kind, kind, failure);
      assert.ok(error.message.includes('bad.vcf'));
    }
  });

  it('4b. multiget omite lo que da 404 y empareja hrefs codificados de otra forma', async () => {
    const good = contactCard('one', 'Ana');
    const { http } = makeHttp(() => xmlResponse(207, multistatus(
      davResponse('/book/a@b.vcf', cardData('e-one', good))
      + '<d:response><d:href>/book/gone.vcf</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>'
      + davResponse('/book/gone2.vcf', '<c:address-data/>', '404 Not Found'),
    )));
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const ids = [`${BOOK_URL}a%40b.vcf`, `${BOOK_URL}gone.vcf`, `${BOOK_URL}gone2.vcf`];
    const result = await source.fetch(book, ids);
    assert.deepEqual(result.map((contact) => contact.remoteId), [ids[0]]);
  });

  it('5a. sin principal ni en la raíz ni en well-known lanza protocol explicativo', async () => {
    const { http } = makeHttp((req) => {
      if (req.method === 'PROPFIND') {
        return xmlResponse(207, multistatus(davResponse(
          '/',
          '<d:resourcetype><d:collection/></d:resourcetype>',
        )));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.listBooks());
    assert.equal(error.kind, 'protocol');
    assert.ok(error.message.includes('principal'));
  });

  it('5b. 404 en el principal lanza notFound explicativo', async () => {
    const { http } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return { status: 404, headers: {}, body: '' };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.listBooks());
    assert.equal(error.kind, 'notFound');
    assert.ok(error.message.includes('principal'));
  });

  it('5c. error en una libreta lanza error en vez de lista incompleta', async () => {
    const { http } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.url === 'https://dav.example/home/') {
        return xmlResponse(207, multistatus(
          davResponse('/home/', '<d:resourcetype><d:collection/></d:resourcetype>')
          + davResponse(
            '/home/ok/',
            '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname>OK</d:displayname>',
          )
          + '<d:response><d:href>/home/rota/</d:href>'
          + '<d:status>HTTP/1.1 503 Service Unavailable</d:status></d:response>',
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.listBooks());
    assert.equal(error.kind, 'server');
    assert.equal(error.status, 503);
  });

  it('6. raíz 200 sin XML o 400/403/404/405/501 prueba well-known', async () => {
    const cases: Array<{ status: number; body: string }> = [
      { status: 200, body: '<html>no es XML' },
      { status: 200, body: '' },
      { status: 400, body: '' },
      { status: 403, body: '' },
      { status: 404, body: '' },
      { status: 405, body: '' },
      { status: 501, body: '' },
    ];
    for (const item of cases) {
      const { http, calls } = makeHttp((req) => {
        if (req.url === BOOK_URL) return { status: item.status, headers: {}, body: item.body };
        if (req.url === 'https://dav.example/.well-known/carddav') {
          return xmlResponse(207, multistatus(davResponse(
            '/book/',
            '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype>'
            + '<d:displayname>Contactos</d:displayname>',
          )));
        }
        throw new Error(`petición inesperada: ${req.method} ${req.url}`);
      });
      const books = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks();
      assert.equal(books.length, 1, `estado ${item.status}`);
      assert.equal(books[0]!.remoteId, BOOK_URL);
      assert.equal(calls[1]!.url, 'https://dav.example/.well-known/carddav');
    }
  });

  it('7. addressbook-home-set con varios href recorre todos', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home1/</d:href><d:href>/home2/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.url === 'https://dav.example/home1/') {
        return xmlResponse(207, multistatus(
          davResponse('/home1/', '<d:resourcetype><d:collection/></d:resourcetype>')
          + davResponse(
            '/home1/a/',
            '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname>A</d:displayname>',
          ),
        ));
      }
      if (req.url === 'https://dav.example/home2/') {
        return xmlResponse(207, multistatus(
          davResponse('/home2/', '<d:resourcetype><d:collection/></d:resourcetype>')
          + davResponse(
            '/home2/b/',
            '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname>B</d:displayname>',
          ),
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const books = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.deepEqual(books.map((bookInfo) => bookInfo.name), ['A', 'B']);
    assert.deepEqual(books.map((bookInfo) => bookInfo.remoteId), [
      'https://dav.example/home1/a/',
      'https://dav.example/home2/b/',
    ]);
    assert.equal(calls.some((req) => req.url === 'https://dav.example/home1/'), true);
    assert.equal(calls.some((req) => req.url === 'https://dav.example/home2/'), true);
  });

  it('8. quita usuario y contraseña de la URL al entrar y de los mensajes', async () => {
    const { http, calls } = makeHttp(() => ({ status: 401, headers: {}, body: '' }));
    const source = cardDavSource(
      http,
      'https://anaprueba:secreta@dav.example/book/',
      auth,
      () => 'uid-1',
    );
    const error = await caught(source.listBooks());
    assert.equal(calls[0]!.url, 'https://dav.example/book/');
    assert.equal(calls[0]!.url.includes('anaprueba'), false);
    assert.equal(calls[0]!.url.includes('secreta'), false);
    assert.equal(error.message.includes('anaprueba'), false);
    assert.equal(error.message.includes('secreta'), false);
  });

  it('9. la tarjeta leída se normaliza a CRLF con salto final', async () => {
    const lfCard = 'BEGIN:VCARD\nVERSION:3.0\nUID:a\nFN:Ana\nEND:VCARD';
    const { http } = makeHttp((req) => {
      if (req.method === 'REPORT') {
        return xmlResponse(207, multistatus(davResponse('/book/a.vcf', cardData('e-a', lfCard))));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const result = await source.fetch(book, [`${BOOK_URL}a.vcf`]);
    assert.equal(result[0]!.raw, lfCard.replace(/\n/g, '\r\n') + '\r\n');
  });

  it('10. tarjeta sin getetag → version null; sin address-data → aviso y se omite', async () => {
    const card = contactCard('a', 'Ana');
    const noData = '<d:getetag>"e-sin-datos"</d:getetag>';
    const noEtag = `<c:address-data><![CDATA[${card}]]></c:address-data>`;
    const { http } = makeHttp((req) => {
      if (req.method === 'REPORT') {
        return xmlResponse(207, multistatus(
          davResponse('/book/no-data.vcf', noData)
          + davResponse('/book/no-etag.vcf', noEtag),
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    };
    let result;
    try {
      result = await source.fetch(book, [`${BOOK_URL}no-data.vcf`, `${BOOK_URL}no-etag.vcf`]);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(result.length, 1);
    assert.equal(result[0]!.remoteId, `${BOOK_URL}no-etag.vcf`);
    assert.equal(result[0]!.version, null);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0]!.includes(`${BOOK_URL}no-data.vcf`));
  });

  it('11. displayname vacío se muestra como «Contactos»', async () => {
    const direct = makeHttp(() => xmlResponse(207, multistatus(davResponse(
      '/book/',
      '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname/>',
    ))));
    const directBooks = await cardDavSource(direct.http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.equal(directBooks[0]!.name, 'Contactos');

    const listed = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.url === 'https://dav.example/home/') {
        return xmlResponse(207, multistatus(davResponse(
          '/home/book/',
          '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname>   </d:displayname>',
        )));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const listedBooks = await cardDavSource(listed.http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.equal(listedBooks[0]!.name, 'Contactos');
  });

  it('12. un 403 al listar las libretas pasa por #assertStatus y da forbidden', async () => {
    const { http } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.url === 'https://dav.example/home/') {
        return { status: 403, headers: {}, body: '' };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const error = await caught(cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks());
    assert.equal(error.kind, 'forbidden');
  });

  it('13a. raíz sin principal recurre a well-known y sigue su principal', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:resourcetype><d:collection/></d:resourcetype>',
        )));
      }
      if (req.url === 'https://dav.example/.well-known/carddav') {
        return xmlResponse(207, multistatus(davResponse(
          '/.well-known/carddav',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home/</d:href></c:addressbook-home-set>',
        )));
      }
      if (req.url === 'https://dav.example/home/') {
        return xmlResponse(207, multistatus(davResponse(
          '/home/book/',
          '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype><d:displayname>Contactos</d:displayname>',
        )));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const books = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.equal(books.length, 1);
    assert.equal(books[0]!.remoteId, 'https://dav.example/home/book/');
    assert.equal(calls.some((req) => req.url === 'https://dav.example/.well-known/carddav'), true);
  });

  it('13b. multiget pide en lotes de 50', async () => {
    const bodies: string[] = [];
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'REPORT') {
        bodies.push(req.body ?? '');
        const gone = [...req.body!.matchAll(/<d:href>([^<]*)<\/d:href>/g)].map((match) => (
          `<d:response><d:href>${match[1]}</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`
        ));
        return xmlResponse(207, multistatus(gone.join('')));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const ids = Array.from({ length: 51 }, (_, index) => `${BOOK_URL}c${index}.vcf`);
    const result = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1').fetch(book, ids);
    assert.equal(result.length, 0);
    assert.equal(calls.length, 2);
    assert.equal(bodies[0]!.match(/<d:href>/g)?.length, 50);
    assert.equal(bodies[1]!.match(/<d:href>/g)?.length, 1);
    assert.ok(bodies[0]!.includes('c49.vcf'));
    assert.equal(bodies[0]!.includes('c50.vcf'), false);
    assert.ok(bodies[1]!.includes('c50.vcf'));
  });

  it('13c. update con force omite If-Match', async () => {
    const raw = contactCard('a', 'Ana');
    const cardUrl = `${BOOK_URL}a.vcf`;
    let uploaded = raw;
    const { http } = makeHttp((req): HttpResponse => {
      if (req.method === 'PUT' && req.url === cardUrl) {
        assert.equal('if-match' in req.headers, false);
        uploaded = req.body ?? '';
        return { status: 204, headers: {}, body: '' };
      }
      if (req.method === 'GET' && req.url === cardUrl) {
        return { status: 200, headers: { etag: '"e2"' }, body: uploaded };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const current = {
      remoteId: cardUrl,
      version: 'e1',
      raw,
      fields: readCard(raw).fields,
      photo: null,
    };
    const result = await source.update(
      book,
      current,
      { ...current.fields, notes: 'forzado' },
      { force: true },
    );
    assert.equal(result.fields.notes, 'forzado');
    assert.equal(result.version, 'e2');
  });

  it('13f. update con force traslada los cambios sobre la tarjeta releída', async () => {
    const raw = contactCard('a', 'Ana');
    const latest = contactCard('a', 'Ana', ['TITLE:Jefa', 'X-NUEVA:servidor']);
    const cardUrl = `${BOOK_URL}a.vcf`;
    let stored = latest;
    const { http, calls } = makeHttp((req): HttpResponse => {
      if (req.method === 'PUT' && req.url === cardUrl) {
        stored = req.body ?? '';
        return { status: 204, headers: {}, body: '' };
      }
      if (req.method === 'GET' && req.url === cardUrl) {
        return { status: 200, headers: { etag: '"e9"' }, body: stored };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const current = { remoteId: cardUrl, version: 'e1', raw, fields: readCard(raw).fields, photo: null };
    const result = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1')
      .update(book, current, { ...current.fields, notes: 'forzado' }, { force: true });
    assert.deepEqual(calls.map((req) => req.method), ['GET', 'PUT', 'GET']);
    assert.equal(result.fields.notes, 'forzado');
    assert.equal(result.fields.jobTitle, 'Jefa');
    assert.ok(stored.includes('X-NUEVA:servidor'));
  });

  it('13d. redirección de https a http lanza protocol y no sigue', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return { status: 301, headers: { location: 'http://dav.example/book2/' }, body: '' };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const error = await caught(cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks());
    assert.equal(error.kind, 'protocol');
    assert.equal(calls.length, 1);
  });

  it('13e. principal en otro host lanza protocol y no se pide', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>https://otro.example/principal/</d:href></d:current-user-principal>',
        )));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const error = await caught(cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks());
    assert.equal(error.kind, 'protocol');
    assert.equal(calls.length, 1);
    assert.equal(calls.some((req) => req.url.includes('otro.example')), false);
  });

  it('9a. 401 → auth sin filtrar el token', async () => {
    const { http } = makeHttp(() => ({ status: 401, headers: {}, body: '' }));
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.listVersions(book));
    assert.equal(error.kind, 'auth');
    assert.equal(error.status, 401);
    assert.equal(error.message.includes('token-secreto'), false);
  });

  it('9b. 429 con Retry-After: 30 → rateLimit con 30000 ms', async () => {
    const { http } = makeHttp(() => ({
      status: 429,
      headers: { 'retry-after': '30' },
      body: '',
    }));
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.listVersions(book));
    assert.equal(error.kind, 'rateLimit');
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterMs, 30000);
  });

  it('9c. un 207 sin multistatus válido da protocol, nunca lista vacía', async () => {
    const html = makeHttp(() => xmlResponse(207, '<html>error del proxy</html>'));
    const errorHtml = await caught(
      cardDavSource(html.http, BOOK_URL, auth, () => 'uid-1').listVersions(book),
    );
    assert.equal(errorHtml.kind, 'protocol');

    const empty = makeHttp(() => xmlResponse(207, '<d:multistatus xmlns:d="DAV:"/>'));
    const errorEmpty = await caught(
      cardDavSource(empty.http, BOOK_URL, auth, () => 'uid-1').listVersions(book),
    );
    assert.equal(errorEmpty.kind, 'protocol');
  });

  it('un 507 en la propia colección lanza error en vez de lista recortada', async () => {
    const collectionError = `<d:response><d:href>/book/</d:href>`
      + `<d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response>`;
    const { http } = makeHttp((req) => {
      if (req.method === 'PROPFIND' && req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(collectionError));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const error = await caught(
      cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listVersions(book),
    );
    assert.equal(error.kind, 'server');
    assert.equal(error.status, 507);
  });

  it('un propstat 404 junto a uno 200 no descarta la tarjeta', async () => {
    const mixed = `<d:response><d:href>/book/a.vcf</d:href>`
      + `<d:propstat><d:prop><d:resourcetype/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>`
      + `<d:propstat><d:prop><d:getetag>"e-a"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`
      + `</d:response>`;
    const { http } = makeHttp((req) => {
      if (req.method === 'PROPFIND' && req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(mixed));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const versions = await source.listVersions(book);
    assert.deepEqual([...versions.entries()], [[`${BOOK_URL}a.vcf`, 'e-a']]);
  });

  it('un multistatus cortado a medias lanza protocol', async () => {
    const truncated = makeHttp(() => xmlResponse(
      207,
      '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/book/</d:href>',
    ));
    const error = await caught(
      cardDavSource(truncated.http, BOOK_URL, auth, () => 'uid-1').listVersions(book),
    );
    assert.equal(error.kind, 'protocol');
  });

  it('lista versiones excluye la colección y las subcolecciones', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PROPFIND' && req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(
          davResponse('/book/', '<d:resourcetype><d:collection/></d:resourcetype>')
          + davResponse('/book/sub/', '<d:resourcetype><d:collection/></d:resourcetype>')
          + davResponse('/book/a.vcf', '<d:resourcetype/><d:getetag>W/"e-a"</d:getetag>'),
        ));
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const versions = await source.listVersions(book);
    assert.deepEqual([...versions.entries()], [[`${BOOK_URL}a.vcf`, 'e-a']]);
    assert.equal(calls[0]!.headers.depth, '1');
  });

  it('capacidades: readOnly según current-user-privilege-set y escribible si falta', async () => {
    const readOnly = makeHttp(() => xmlResponse(207, multistatus(davResponse(
      '/book/',
      '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype>'
      + '<d:current-user-privilege-set><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>',
    ))));
    const roBooks = await cardDavSource(readOnly.http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.equal(roBooks[0]!.capabilities.readOnly, true);

    const writable = makeHttp(() => xmlResponse(207, multistatus(davResponse(
      '/book/',
      '<d:resourcetype><d:collection/><c:addressbook/></d:resourcetype>',
    ))));
    const rwBooks = await cardDavSource(writable.http, BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.equal(rwBooks[0]!.capabilities.readOnly, false);
  });

  it('create usa If-None-Match: * en <libreta>/<uid>.vcf y relee la tarjeta', async () => {
    const cardUrl = `${BOOK_URL}uid-1.vcf`;
    let uploaded = '';
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'PUT' && req.url === cardUrl) {
        assert.equal(req.headers['if-none-match'], '*');
        assert.equal('if-match' in req.headers, false);
        uploaded = req.body ?? '';
        return { status: 201, headers: { etag: '"put"' }, body: '' };
      }
      if (req.method === 'GET' && req.url === cardUrl) {
        return { status: 200, headers: { etag: '"final"' }, body: uploaded };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const result = await source.create(book, fieldsWith({ givenName: 'Ana', displayName: 'Ana' }));
    assert.equal(result.remoteId, cardUrl);
    assert.equal(result.version, 'final');
    assert.equal(result.fields.givenName, 'Ana');
    assert.equal(calls.length, 2);
  });

  it('remove trata 404 como ya borrado y no lanza', async () => {
    const { http, calls } = makeHttp((req) => {
      if (req.method === 'DELETE' && req.url === `${BOOK_URL}a.vcf`) {
        return { status: 404, headers: {}, body: '' };
      }
      throw new Error(`petición inesperada: ${req.method} ${req.url}`);
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    await source.remove(book, `${BOOK_URL}a.vcf`, 'e1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.headers['if-match'], '"e1"');
  });

  it('no escribe un remoteId de otro host', async () => {
    const { http, calls } = makeHttp(() => {
      throw new Error('no debe hacer peticiones');
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    const error = await caught(source.remove(book, 'https://otro.example/a.vcf', 'e1'));
    assert.equal(error.kind, 'protocol');
    assert.equal(calls.length, 0);
  });

  it('listVersions lanza si una tarjeta llega sin 2xx y sin ser 404', async () => {
    const status = (value: string): string => `<d:status>HTTP/1.1 ${value}</d:status>`;
    const failures: Array<[string, string]> = [
      [`<d:href>/book/a.vcf</d:href>${status('503 Service Unavailable')}`, 'server'],
      [`<d:href>/book/a.vcf</d:href><d:propstat><d:prop><d:getetag/></d:prop>${status('500 Error')}</d:propstat>`, 'server'],
      [
        `<d:href>/book/a.vcf</d:href><d:propstat><d:prop><d:resourcetype/></d:prop>${status('200 OK')}</d:propstat>`
        + `<d:propstat><d:prop><d:getetag/></d:prop>${status('500 Error')}</d:propstat>`,
        'server',
      ],
      [`<d:href>/bo%6Fk/</d:href>${status('507 Insufficient Storage')}`, 'server'],
      ['<d:href>/book/a.vcf</d:href>', 'protocol'],
    ];
    for (const [failure, kind] of failures) {
      const { http } = makeHttp(() => xmlResponse(207, multistatus(
        davResponse('/book/b.vcf', '<d:getetag>"b"</d:getetag>') + `<d:response>${failure}</d:response>`,
      )));
      const error = await caught(cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listVersions(book));
      assert.equal(error.kind, kind, failure);
    }
  });

  it('listVersions omite las 404 y admite el getetag 404 de la propia colección', async () => {
    const { http } = makeHttp(() => xmlResponse(207, multistatus(
      davResponse('/book/', '<d:getetag/>', '404 Not Found')
      + '<d:response><d:href>/book/gone.vcf</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>'
      + davResponse('/book/gone2.vcf', '<d:getetag/>', '404 Not Found')
      + davResponse('/book/a.vcf', '<d:getetag>"a"</d:getetag>'),
    )));
    const versions = await cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listVersions(book);
    assert.deepEqual([...versions.keys()], [`${BOOK_URL}a.vcf`]);
  });

  it('una respuesta sin href, vacía o con varios lanza protocol', async () => {
    const status = '<d:status>HTTP/1.1 200 OK</d:status>';
    const broken = [
      `<d:response>${status}</d:response>`,
      '<d:response/>',
      `<d:response><d:href/>${status}</d:response>`,
      `<d:response><d:href>/book/a.vcf</d:href><d:href>/book/b.vcf</d:href>${status}</d:response>`,
    ];
    for (const response of broken) {
      const { http } = makeHttp(() => xmlResponse(207, multistatus(
        davResponse('/book/c.vcf', '<d:getetag>"c"</d:getetag>') + response,
      )));
      const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
      assert.equal((await caught(source.listVersions(book))).kind, 'protocol', response);
      assert.equal((await caught(source.fetch(book, [`${BOOK_URL}c.vcf`]))).kind, 'protocol', response);
    }
  });

  it('listBooks lanza ante un propstat con error distinto de 404 y admite el 404', async () => {
    const listing = (second: string): HttpFn => makeHttp((req) => {
      if (req.url === BOOK_URL) {
        return xmlResponse(207, multistatus(davResponse(
          '/book/',
          '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>',
        )));
      }
      if (req.url === 'https://dav.example/principal/') {
        return xmlResponse(207, multistatus(davResponse(
          '/principal/',
          '<c:addressbook-home-set><d:href>/home/</d:href></c:addressbook-home-set>',
        )));
      }
      return xmlResponse(207, multistatus(
        `<d:response><d:href>/home/a/</d:href><d:propstat><d:prop><d:displayname>A</d:displayname></d:prop>`
        + `<d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><d:resourcetype/></d:prop>`
        + `<d:status>HTTP/1.1 ${second}</d:status></d:propstat></d:response>`,
      ));
    }).http;
    const error = await caught(cardDavSource(listing('500 Error'), BOOK_URL, auth, () => 'uid-1').listBooks());
    assert.equal(error.kind, 'server');
    const books = await cardDavSource(listing('404 Not Found'), BOOK_URL, auth, () => 'uid-1').listBooks();
    assert.deepEqual(books, []);
  });

  it('una URL no válida se rechaza sin mostrar la contraseña ni pedir nada', async () => {
    for (const url of ['https://u:SECRETA@host:abc/', 'u:SECRETA@host/dav']) {
      const { http, calls } = makeHttp(() => ({ status: 401, headers: {}, body: '' }));
      const error = await caught(cardDavSource(http, url, auth, () => 'uid-1').listBooks());
      assert.equal(error.kind, 'protocol');
      assert.equal(error.message.includes('SECRETA'), false, error.message);
      assert.equal(calls.length, 0);
    }
  });

  it('403 o 404 en todo el descubrimiento da forbidden o notFound', async () => {
    for (const [status, kind] of [[403, 'forbidden'], [404, 'notFound']] as const) {
      const { http } = makeHttp(() => ({ status, headers: {}, body: '' }));
      const error = await caught(cardDavSource(http, BOOK_URL, auth, () => 'uid-1').listBooks());
      assert.equal(error.kind, kind);
      assert.equal(error.status, status);
    }
  });

  it('storedFields devuelve lo que se leería de la tarjeta escrita, sin red', () => {
    const { http, calls } = makeHttp(() => {
      throw new Error('no debe hacer peticiones');
    });
    const source = cardDavSource(http, BOOK_URL, auth, () => {
      throw new Error('no debe gastar un uid');
    });
    const stored = source.storedFields(book, fieldsWith({
      givenName: 'Ana',
      emails: [{ value: ' ana@example.es ', kind: 'mobile', label: null }],
    }));
    assert.equal(stored.displayName, 'Ana');
    assert.equal(stored.emails[0]!.value, 'ana@example.es');
    assert.equal(calls.length, 0);
  });
});

describe('source-carddav: contra pérdidas de datos', () => {
  it('un listado 200 vacío es protocol', async () => {
    const { http } = makeHttp(() => xmlResponse(200, ''));
    const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
    assert.equal((await caught(source.listVersions(book))).kind, 'protocol');
    assert.equal((await caught(source.listBooks())).kind, 'protocol');
  });

  it('un fallo de authorization es network sin su mensaje; un SourceError pasa tal cual', async () => {
    const { http, calls } = makeHttp(() => xmlResponse(200, ''));
    const broken = cardDavSource(http, BOOK_URL, async () => {
      throw new Error('clave secreta ilegible');
    }, () => 'uid-1');
    const error = await caught(broken.listVersions(book));
    assert.equal(error.kind, 'network');
    assert.equal(error.message.includes('secreta'), false);
    const original = new SourceError('auth', 'Vuelve a conectar.');
    const expired = cardDavSource(http, BOOK_URL, async () => {
      throw original;
    }, () => 'uid-1');
    assert.equal(await caught(expired.listVersions(book)), original);
    assert.equal(calls.length, 0);
  });

  it('alta con relectura fallida devuelve la tarjeta enviada con el etag del PUT', async () => {
    const cases: Array<{ headers: Record<string, string>; reread: number; version: string | null }> = [
      { headers: { etag: '"put"' }, reread: 403, version: 'put' },
      { headers: {}, reread: 500, version: null },
    ];
    for (const { headers, reread, version } of cases) {
      let uploaded = '';
      const { http, calls } = makeHttp((req) => {
        if (req.method === 'PUT') {
          uploaded = req.body ?? '';
          return { status: 201, headers, body: '' };
        }
        return { status: reread, headers: {}, body: '' };
      });
      const source = cardDavSource(http, BOOK_URL, auth, () => 'uid-1');
      const result = await source.create(book, fieldsWith({ givenName: 'Ana', displayName: 'Ana' }));
      assert.equal(result.remoteId, `${BOOK_URL}uid-1.vcf`);
      assert.equal(result.version, version);
      assert.equal(result.raw, uploaded);
      assert.equal(result.fields.givenName, 'Ana');
      assert.equal(calls.length, 2);
    }
  });
});
