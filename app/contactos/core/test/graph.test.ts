import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GRAPH_CONTACTS_SCOPES, graphSource } from '../src/graph/index.ts';
import { graphCreateBody } from '../src/graph/map.ts';
import { emptyFields, SourceError } from '../src/index.ts';
import type { ContactFields, HttpRequest, HttpResponse, RemoteBook, StoredContact } from '../src/index.ts';

const BASE = 'https://graph.microsoft.com/v1.0';

const defaultBook: RemoteBook = {
  remoteId: '',
  name: 'Contactos',
  capabilities: {
    readOnly: false,
    fields: [],
    maxEmails: 3,
    emailLabels: false,
    phoneKinds: ['home', 'work', 'mobile'],
    customLabels: false,
    birthdayWithoutYear: false,
  },
};

type Handler = (request: HttpRequest) => HttpResponse;

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
  return { status, headers, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function makeServer(handler: Handler): { http: (request: HttpRequest) => Promise<HttpResponse>; calls: HttpRequest[] } {
  const calls: HttpRequest[] = [];
  return {
    calls,
    http: async (request: HttpRequest) => {
      calls.push(request);
      return handler(request);
    },
  };
}

function header(request: HttpRequest, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(request.headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}

function resource(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'c1',
    changeKey: 'ck1',
    givenName: 'Ana',
    surname: 'Pérez',
    displayName: 'Ana Pérez',
    emailAddresses: [{ address: 'ana@example.com' }],
    mobilePhone: '600111222',
    businessHomePage: 'https://example.com',
    ...overrides,
  };
}

function currentFrom(
  fields: ContactFields,
  version: string | null = 'ck1',
  remoteId = 'c1',
): Omit<StoredContact, 'bookId'> {
  const raw = JSON.stringify({ ...graphCreateBody(fields), id: remoteId, changeKey: version });
  return { remoteId, version, raw, fields, photo: null };
}

function fourEmails(): ContactFields {
  return {
    ...emptyFields(),
    emails: ['a', 'b', 'c', 'd'].map((key) => ({ value: `${key}@example.com`, kind: 'work' as const, label: null })),
  };
}

async function rejectsWith(
  promise: Promise<unknown>,
  kind: string,
  check?: (error: SourceError) => void,
): Promise<SourceError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof SourceError, 'se esperaba un SourceError');
  assert.equal(caught.kind, kind);
  if (check !== undefined) check(caught);
  return caught;
}

describe('GRAPH_CONTACTS_SCOPES', () => {
  it('declara los permisos de contactos, offline y correo', () => {
    assert.deepEqual([...GRAPH_CONTACTS_SCOPES], [
      'https://graph.microsoft.com/Contacts.ReadWrite',
      'offline_access',
      'openid',
      'email',
    ]);
  });
});

describe('Graph: libros y listado', () => {
  it('listBooks devuelve la libreta predeterminada y las carpetas paginadas con Prefer', async () => {
    const server = makeServer((request) => {
      if (request.url.includes('$skiptoken=2')) {
        return jsonResponse(200, { value: [{ id: 'f2', displayName: 'Familia' }] });
      }
      return jsonResponse(200, {
        value: [{ id: 'f1', displayName: 'Trabajo' }],
        '@odata.nextLink': `${BASE}/me/contactFolders?$skiptoken=2`,
      });
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const books = await source.listBooks();
    assert.deepEqual(books.map((book) => [book.remoteId, book.name]), [
      ['', 'Contactos'],
      ['f1', 'Trabajo'],
      ['f2', 'Familia'],
    ]);
    const caps = books[0]!.capabilities;
    assert.equal(caps.maxEmails, 3);
    assert.equal(caps.emailLabels, false);
    assert.equal(caps.customLabels, false);
    assert.equal(caps.birthdayWithoutYear, false);
    assert.deepEqual([...caps.phoneKinds], ['home', 'work', 'mobile']);
    assert.equal(caps.fields.includes('urls'), true);
    assert.equal(server.calls.length, 2);
    for (const call of server.calls) {
      assert.equal(header(call, 'Prefer'), 'IdType="ImmutableId"');
      assert.equal(header(call, 'authorization'), 'Bearer tok');
    }
  });

  it('listVersions pagina con $top=100 y fetch aprovecha lo listado sin otra petición', async () => {
    const server = makeServer((request) => {
      if (request.url.includes('$skiptoken=2')) {
        return jsonResponse(200, { value: [resource({ id: 'c2', changeKey: 'ck2', givenName: 'Luis' })] });
      }
      return jsonResponse(200, {
        value: [resource({ id: 'c1', changeKey: 'ck1' })],
        '@odata.nextLink': `${BASE}/me/contacts?$skiptoken=2`,
      });
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const versions = await source.listVersions(defaultBook);
    assert.deepEqual([...versions.entries()], [['c1', 'ck1'], ['c2', 'ck2']]);
    assert.equal(server.calls.length, 2);
    assert.equal(server.calls[0]!.url, `${BASE}/me/contacts?$top=100`);
    server.calls.length = 0;
    const contacts = await source.fetch(defaultBook, ['c1', 'c2']);
    assert.deepEqual(contacts.map((contact) => contact.remoteId), ['c1', 'c2']);
    assert.equal(contacts[1]!.fields.givenName, 'Luis');
    assert.equal(server.calls.length, 0);
  });

  it('fetch pide solo los contactos que no estaban listados', async () => {
    const server = makeServer((request) => {
      assert.equal(request.method, 'GET');
      assert.equal(request.url, `${BASE}/me/contacts/c9`);
      return jsonResponse(200, resource({ id: 'c9', changeKey: 'ck9', givenName: 'Eva' }));
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const contacts = await source.fetch(defaultBook, ['c9']);
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0]!.remoteId, 'c9');
    assert.equal(contacts[0]!.version, 'ck9');
    assert.equal(contacts[0]!.fields.givenName, 'Eva');
    assert.equal(server.calls.length, 1);
  });

  it('un 200 sin value o con elementos ilegibles da protocol', async () => {
    const noValue = makeServer(() => jsonResponse(200, {}));
    const noValueSource = graphSource(noValue.http, async () => 'Bearer tok');
    await rejectsWith(noValueSource.listVersions(defaultBook), 'protocol');
    await rejectsWith(noValueSource.listBooks(), 'protocol');
    const badContact = makeServer(() => jsonResponse(200, { value: ['roto'] }));
    const badContactSource = graphSource(badContact.http, async () => 'Bearer tok');
    await rejectsWith(badContactSource.listVersions(defaultBook), 'protocol');
    const badBook = makeServer(() => jsonResponse(200, { value: [42] }));
    const badBookSource = graphSource(badBook.http, async () => 'Bearer tok');
    await rejectsWith(badBookSource.listBooks(), 'protocol');
  });

  it('usa rutas de contactFolders/{id} en listar, fetch, crear, editar y borrar', async () => {
    const folderBook: RemoteBook = { ...defaultBook, remoteId: 'folder-1', name: 'Trabajo' };
    const collection = `${BASE}/me/contactFolders/folder-1/contacts`;
    const server = makeServer((request) => {
      if (request.method === 'GET' && request.url === `${collection}?$top=100`) {
        return jsonResponse(200, { value: [resource({ id: 'c1', changeKey: 'ck1' })] });
      }
      if (request.method === 'GET' && request.url === `${collection}/c2`) {
        return jsonResponse(200, resource({ id: 'c2', changeKey: 'ck2' }));
      }
      if (request.method === 'POST' && request.url === collection) {
        return jsonResponse(201, resource({ id: 'c3', changeKey: 'ck3' }));
      }
      if (request.method === 'GET' && request.url === `${collection}/c1`) {
        return jsonResponse(200, resource({ id: 'c1', changeKey: 'ck1' }));
      }
      if (request.method === 'PATCH' && request.url === `${collection}/c1`) {
        return jsonResponse(200, resource({ id: 'c1', changeKey: 'ck2' }));
      }
      if (request.method === 'DELETE' && request.url === `${collection}/c1`) {
        return jsonResponse(204, '');
      }
      throw new Error(`ruta inesperada: ${request.method} ${request.url}`);
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const versions = await source.listVersions(folderBook);
    assert.equal(versions.get('c1'), 'ck1');
    const fetched = await source.fetch(folderBook, ['c2']);
    assert.equal(fetched[0]!.remoteId, 'c2');
    const created = await source.create(folderBook, { ...emptyFields(), givenName: 'Eva' });
    assert.equal(created.remoteId, 'c3');
    const before = { ...emptyFields(), givenName: 'Ana' };
    const updated = await source.update(
      folderBook,
      currentFrom(before, 'ck1', 'c1'),
      { ...before, givenName: 'Ana María' },
    );
    assert.equal(updated.version, 'ck2');
    await source.remove(folderBook, 'c1', 'ck1');
    assert.deepEqual(
      server.calls.map((call) => `${call.method} ${call.url.replace(collection, '{collection}')}`),
      [
        'GET {collection}?$top=100',
        'GET {collection}/c2',
        'POST {collection}',
        'GET {collection}/c1',
        'PATCH {collection}/c1',
        'GET {collection}/c1',
        'DELETE {collection}/c1',
      ],
    );
  });
});

describe('Graph: criterio 7 (changeKey y force)', () => {
  it('changeKey distinto da conflict sin hacer PATCH', async () => {
    const server = makeServer((request) => {
      assert.equal(request.method, 'GET');
      return jsonResponse(200, resource({ changeKey: 'ck-nuevo' }));
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const current = currentFrom({ ...emptyFields(), givenName: 'Ana' }, 'ck-viejo');
    const next = { ...current.fields, givenName: 'Ana María' };
    await rejectsWith(source.update(defaultBook, current, next), 'conflict');
    assert.equal(server.calls.some((call) => call.method === 'PATCH'), false);
  });

  it('tras conflict borra la entrada de caché y vuelve a pedir el contacto', async () => {
    const server = makeServer((request) => {
      if (request.url.includes('?$top=100')) {
        return jsonResponse(200, { value: [resource({ id: 'c1', changeKey: 'ck-viejo' })] });
      }
      if (request.method === 'GET') {
        return jsonResponse(200, resource({ id: 'c1', changeKey: 'ck-nuevo' }));
      }
      return jsonResponse(500, {});
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    await source.listVersions(defaultBook);
    const current = currentFrom({ ...emptyFields(), givenName: 'Ana' }, 'ck-viejo');
    await rejectsWith(source.update(defaultBook, current, { ...current.fields, givenName: 'Otra' }), 'conflict');
    const singleGetsBefore = server.calls.filter(
      (call) => call.method === 'GET' && !call.url.includes('?$top=100'),
    ).length;
    const contacts = await source.fetch(defaultBook, ['c1']);
    const singleGetsAfter = server.calls.filter(
      (call) => call.method === 'GET' && !call.url.includes('?$top=100'),
    ).length;
    assert.equal(singleGetsBefore, 1);
    assert.equal(singleGetsAfter, 2);
    assert.equal(contacts[0]!.version, 'ck-nuevo');
  });

  it('con force hace PATCH solo de lo cambiado', async () => {
    const server = makeServer((request) => {
      if (request.method === 'GET') return jsonResponse(200, resource({ changeKey: 'ck-nuevo' }));
      if (request.method === 'PATCH') {
        return jsonResponse(200, resource({ changeKey: 'ck-tras-patch', givenName: 'Ana María' }));
      }
      return jsonResponse(500, {});
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const current = currentFrom({ ...emptyFields(), givenName: 'Ana', notes: 'hola' }, 'ck-viejo');
    const next = { ...current.fields, givenName: 'Ana María' };
    const updated = await source.update(defaultBook, current, next, { force: true });
    assert.equal(updated.version, 'ck-tras-patch');
    assert.equal(updated.fields.givenName, 'Ana María');
    const patches = server.calls.filter((call) => call.method === 'PATCH');
    assert.equal(patches.length, 1);
    assert.equal(patches[0]!.url, `${BASE}/me/contacts/c1`);
    assert.deepEqual(JSON.parse(patches[0]!.body!), { givenName: 'Ana María' });
  });

  it('al cambiar teléfonos envía los campos de teléfono y al cambiar grupos las categorías', async () => {
    const server = makeServer((request) => {
      if (request.method === 'GET') {
        return jsonResponse(200, resource({ changeKey: 'ck1' }));
      }
      if (request.method === 'PATCH') {
        return jsonResponse(200, resource({
          changeKey: 'ck2',
          categories: ['Amigos', 'Trabajo'],
        }));
      }
      return jsonResponse(500, {});
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const before = {
      ...emptyFields(),
      givenName: 'Ana',
      phones: [{ value: '910000111', kind: 'work' as const, label: null }],
      groups: ['Viejo'],
    };
    const after = {
      ...before,
      phones: [
        { value: '910000222', kind: 'work' as const, label: null },
        { value: '600000222', kind: 'mobile' as const, label: null },
        { value: '910000333', kind: 'home' as const, label: null },
      ],
      groups: ['Amigos', 'Trabajo'],
    };
    const updated = await source.update(defaultBook, currentFrom(before), after);
    const patch = server.calls.find((call) => call.method === 'PATCH');
    assert.ok(patch !== undefined);
    assert.deepEqual(JSON.parse(patch.body!), {
      mobilePhone: '600000222',
      businessPhones: ['910000222'],
      homePhones: ['910000333'],
      categories: ['Amigos', 'Trabajo'],
    });
    assert.deepEqual(updated.fields.groups, ['Amigos', 'Trabajo']);
  });

  it('al cambiar direcciones envía las direcciones enteras y solo ese campo', async () => {
    const server = makeServer((request) => {
      if (request.method === 'GET') return jsonResponse(200, resource({ changeKey: 'ck1' }));
      if (request.method === 'PATCH') return jsonResponse(200, resource({ changeKey: 'ck2' }));
      return jsonResponse(500, {});
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const before = {
      ...emptyFields(),
      givenName: 'Ana',
      addresses: [{ street: 'Calle 1', city: 'Madrid', region: '', postalCode: '', country: '', kind: 'home' as const, label: null }],
    };
    const after = {
      ...before,
      addresses: [{ street: 'Calle 2', city: 'Madrid', region: '', postalCode: '', country: '', kind: 'home' as const, label: null }],
    };
    await source.update(defaultBook, currentFrom(before), after);
    const patch = server.calls.find((call) => call.method === 'PATCH');
    assert.ok(patch !== undefined);
    const body = JSON.parse(patch.body!) as Record<string, unknown>;
    assert.equal('givenName' in body, false);
    assert.deepEqual(body['homeAddress'], {
      street: 'Calle 2',
      city: 'Madrid',
      state: '',
      postalCode: '',
      countryOrRegion: '',
    });
    assert.equal(body['businessAddress'], null);
  });
});

describe('Graph: criterio 8 (cuatro correos)', () => {
  it('create con cuatro correos da protocol sin ninguna petición', async () => {
    const server = makeServer(() => jsonResponse(201, resource()));
    const source = graphSource(server.http, async () => 'Bearer tok');
    await rejectsWith(source.create(defaultBook, fourEmails()), 'protocol');
    assert.equal(server.calls.length, 0);
  });

  it('update con cuatro correos da protocol antes incluso del GET', async () => {
    const server = makeServer(() => jsonResponse(200, resource()));
    const source = graphSource(server.http, async () => 'Bearer tok');
    const current = currentFrom(emptyFields());
    await rejectsWith(source.update(defaultBook, current, fourEmails()), 'protocol');
    assert.equal(server.calls.length, 0);
  });

  it('más de un móvil o dos direcciones del mismo tipo son protocol sin petición', async () => {
    const server = makeServer(() => jsonResponse(201, resource()));
    const source = graphSource(server.http, async () => 'Bearer tok');
    const twoMobiles: ContactFields = {
      ...emptyFields(),
      phones: [
        { value: '600111222', kind: 'mobile', label: null },
        { value: '600333444', kind: 'mobile', label: null },
      ],
    };
    await rejectsWith(source.create(defaultBook, twoMobiles), 'protocol');
    const twoHomes: ContactFields = {
      ...emptyFields(),
      addresses: [
        { street: 'A', city: '', region: '', postalCode: '', country: '', kind: 'home', label: null },
        { street: 'B', city: '', region: '', postalCode: '', country: '', kind: 'home', label: null },
      ],
    };
    await rejectsWith(source.create(defaultBook, twoHomes), 'protocol');
    const twoUrls: ContactFields = {
      ...emptyFields(),
      urls: [
        { value: 'https://a.example.com', kind: 'work', label: null },
        { value: 'https://b.example.com', kind: 'work', label: null },
      ],
    };
    await rejectsWith(source.create(defaultBook, twoUrls), 'protocol');
    assert.equal(server.calls.length, 0);
  });
});

describe('Graph: criterio 9 (errores comunes)', () => {
  it('401 da auth', async () => {
    const server = makeServer(() => jsonResponse(401, {}));
    const source = graphSource(server.http, async () => 'Bearer tok');
    await rejectsWith(source.listBooks(), 'auth', (error) => assert.equal(error.status, 401));
  });

  it('429 con Retry-After: 30 da rateLimit de 30000 ms', async () => {
    const server = makeServer(() => jsonResponse(429, {}, { 'retry-after': '30' }));
    const source = graphSource(server.http, async () => 'Bearer tok');
    await rejectsWith(source.listBooks(), 'rateLimit', (error) => {
      assert.equal(error.status, 429);
      assert.equal(error.retryAfterMs, 30000);
    });
  });

  it('nextLink a otro host da protocol y no se sigue', async () => {
    let first = true;
    const server = makeServer(() => {
      if (first) {
        first = false;
        return jsonResponse(200, {
          value: [],
          '@odata.nextLink': 'https://otro.example.com/v1.0/me/contactFolders?$skiptoken=2',
        });
      }
      return jsonResponse(200, { value: [] });
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    await rejectsWith(source.listBooks(), 'protocol');
    assert.equal(server.calls.length, 1);
  });

  it('nextLink http del mismo host da protocol', async () => {
    let first = true;
    const server = makeServer(() => {
      if (first) {
        first = false;
        return jsonResponse(200, {
          value: [],
          '@odata.nextLink': 'http://graph.microsoft.com/v1.0/me/contactFolders?$skiptoken=2',
        });
      }
      return jsonResponse(200, { value: [] });
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    await rejectsWith(source.listBooks(), 'protocol');
    assert.equal(server.calls.length, 1);
  });

  it('403, 404, 409, 412, 5xx y excepción de red se traducen a su tipo', async () => {
    const cases: Array<[number, string]> = [
      [403, 'forbidden'],
      [404, 'notFound'],
      [409, 'conflict'],
      [412, 'conflict'],
      [503, 'server'],
    ];
    for (const [status, kind] of cases) {
      const server = makeServer(() => jsonResponse(status, {}));
      const source = graphSource(server.http, async () => 'Bearer tok');
      await rejectsWith(source.listBooks(), kind);
    }
    const broken = makeServer(() => {
      throw new Error('sin red');
    });
    const source = graphSource(broken.http, async () => 'Bearer tok');
    await rejectsWith(source.listBooks(), 'network');
  });

  it('los mensajes de error no incluyen el token', async () => {
    const server = makeServer(() => jsonResponse(401, {}));
    const source = graphSource(server.http, async () => 'Bearer secreto-123');
    const error = await rejectsWith(source.listBooks(), 'auth');
    assert.equal(error.message.includes('secreto-123'), false);
  });
});

describe('Graph: escritura y mapeo', () => {
  it('create envía los campos mapeados y devuelve el contacto creado', async () => {
    const server = makeServer((request) => {
      assert.equal(request.method, 'POST');
      assert.equal(request.url, `${BASE}/me/contacts`);
      return jsonResponse(201, resource({
        id: 'nuevo',
        changeKey: 'ck-nuevo',
        givenName: 'Eva',
        birthday: { dateTime: '1990-05-01T23:00:00-05:00', timeZone: 'America/Bogota' },
        categories: ['Amigos', 'Amigos'],
      }));
    });
    const source = graphSource(server.http, async () => 'Bearer tok');
    const fields: ContactFields = {
      ...emptyFields(),
      givenName: 'Eva',
      emails: [{ value: 'eva@example.com', kind: 'work', label: null }],
      phones: [
        { value: '910000111', kind: 'home', label: null },
        { value: '600000222', kind: 'mobile', label: null },
        { value: '910000333', kind: 'work', label: null },
      ],
      urls: [{ value: 'https://eva.example.com', kind: 'work', label: null }],
      addresses: [{
        street: 'Calle 1', city: 'Madrid', region: 'Madrid', postalCode: '28001', country: 'España',
        kind: 'work', label: null,
      }],
      birthday: { year: 1990, month: 5, day: 1 },
      groups: ['Amigos', 'Amigos'],
    };
    const created = await source.create(defaultBook, fields);
    const sent = JSON.parse(server.calls[0]!.body!) as Record<string, unknown>;
    assert.equal(sent['givenName'], 'Eva');
    assert.deepEqual(sent['emailAddresses'], [{ address: 'eva@example.com' }]);
    assert.equal(sent['mobilePhone'], '600000222');
    assert.deepEqual(sent['businessPhones'], ['910000333']);
    assert.deepEqual(sent['homePhones'], ['910000111']);
    assert.equal(sent['businessHomePage'], 'https://eva.example.com');
    assert.deepEqual(sent['categories'], ['Amigos']);
    assert.deepEqual(sent['birthday'], { dateTime: '1990-05-01T00:00:00Z', timeZone: 'UTC' });
    assert.equal(created.remoteId, 'nuevo');
    assert.equal(created.version, 'ck-nuevo');
    assert.equal(created.photo, null);
    assert.deepEqual(created.fields.birthday, { year: 1990, month: 5, day: 1 });
    assert.deepEqual(created.fields.groups, ['Amigos']);
    assert.ok(created.raw.includes('nuevo'));
  });

  it('el cumpleaños se lee como fecha escrita sin convertir zona', async () => {
    const server = makeServer(() => jsonResponse(200, resource({
      birthday: { dateTime: '2000-01-01T23:30:00-08:00', timeZone: 'America/Los_Angeles' },
    })));
    const source = graphSource(server.http, async () => 'Bearer tok');
    const contacts = await source.fetch(defaultBook, ['c1']);
    assert.deepEqual(contacts[0]!.fields.birthday, { year: 2000, month: 1, day: 1 });
  });

  it('remove acepta 404 como ya borrado y lanza otros errores', async () => {
    const okServer = makeServer(() => jsonResponse(404, {}));
    const okSource = graphSource(okServer.http, async () => 'Bearer tok');
    await okSource.remove(defaultBook, 'c1', null);
    assert.equal(okServer.calls[0]!.method, 'DELETE');
    assert.equal(header(okServer.calls[0]!, 'Prefer'), 'IdType="ImmutableId"');
    const badServer = makeServer(() => jsonResponse(500, {}));
    const badSource = graphSource(badServer.http, async () => 'Bearer tok');
    await rejectsWith(badSource.remove(defaultBook, 'c1', null), 'server');
  });
});

/** Contacto coherente: `fields` es lo que la fuente lee de `raw`. */
async function readContact(raw: Record<string, unknown>): Promise<Omit<StoredContact, 'bookId'>> {
  const source = graphSource(async () => jsonResponse(200, raw), async () => 'Bearer tok');
  return (await source.fetch(defaultBook, ['c1']))[0]!;
}

/** Ejecuta update contra un servidor que devuelve `serverRaw` y entrega el cuerpo del PATCH. */
async function patchOf(
  serverRaw: Record<string, unknown>,
  current: Omit<StoredContact, 'bookId'>,
  fields: ContactFields,
  opts?: { force?: boolean },
): Promise<Record<string, unknown>> {
  const server = makeServer(() => jsonResponse(200, serverRaw));
  await graphSource(server.http, async () => 'Bearer tok').update(defaultBook, current, fields, opts);
  const patch = server.calls.find((call) => call.method === 'PATCH');
  assert.ok(patch !== undefined);
  return JSON.parse(patch.body!) as Record<string, unknown>;
}

describe('Graph: storedFields', () => {
  it('devuelve los campos como se releerían, sin peticiones', () => {
    const server = makeServer(() => jsonResponse(500, {}));
    const source = graphSource(server.http, async () => 'Bearer tok');
    const address = { city: '', region: '', postalCode: '', country: '', label: null };
    const stored = source.storedFields(defaultBook, {
      ...emptyFields(),
      givenName: 'Ana',
      emails: [
        { value: 'ana@example.com', kind: 'home', label: null },
        { value: 'b@example.com', kind: 'custom', label: 'Club' },
        { value: '  ', kind: 'work', label: null },
      ],
      phones: [
        { value: '600000001', kind: 'mobile', label: null },
        { value: '910000001', kind: 'home', label: null },
      ],
      urls: [
        { value: 'https://a.example.com', kind: 'work', label: null },
        { value: 'https://b.example.com', kind: 'work', label: null },
      ],
      addresses: [
        { ...address, street: 'Trabajo 1', kind: 'work' },
        { ...address, street: '', kind: 'other' },
        { ...address, street: 'Casa 1', kind: 'home' },
      ],
      birthday: { year: null, month: 5, day: 1 },
      groups: ['A', 'A', ''],
    });
    assert.deepEqual(stored, {
      ...emptyFields(),
      givenName: 'Ana',
      emails: [
        { value: 'ana@example.com', kind: 'other', label: null },
        { value: 'b@example.com', kind: 'other', label: null },
      ],
      phones: [
        { value: '910000001', kind: 'home', label: null },
        { value: '600000001', kind: 'mobile', label: null },
      ],
      urls: [{ value: 'https://a.example.com', kind: 'work', label: null }],
      addresses: [
        { ...address, street: 'Casa 1', kind: 'home' },
        { ...address, street: 'Trabajo 1', kind: 'work' },
      ],
      groups: ['A'],
    });
    assert.equal(server.calls.length, 0);
  });
});

describe('Graph: base de la edición', () => {
  it('sin force la base sale del raw de current', async () => {
    const raw = resource({ categories: ['Del raw'] });
    const read = await readContact(raw);
    const current = { ...read, fields: { ...read.fields, groups: [] } };
    const server = resource({ categories: ['Del servidor'] });
    const body = await patchOf(server, current, { ...current.fields, groups: ['Nuevo'] });
    assert.deepEqual(body, { categories: ['Del raw', 'Nuevo'] });
  });

  it('con force no pisa lo que cambió el servidor en otros campos ni dentro de listas', async () => {
    const current = await readContact(resource({
      personalNotes: 'vieja',
      categories: ['A'],
      emailAddresses: [{ name: 'Nombre viejo', address: 'ana@example.com' }],
    }));
    const serverRaw = resource({
      changeKey: 'ck9',
      personalNotes: 'del servidor',
      categories: ['A', 'Servidor'],
      emailAddresses: [{ name: 'Nombre del servidor', address: 'ana@example.com' }],
    });
    const body = await patchOf(serverRaw, current, {
      ...current.fields,
      emails: [...current.fields.emails, { value: 'nueva@example.com', kind: 'other', label: null }],
      groups: ['A', 'Mio'],
    }, { force: true });
    assert.deepEqual(body, {
      emailAddresses: [
        { name: 'Nombre del servidor', address: 'ana@example.com' },
        { address: 'nueva@example.com' },
      ],
      categories: ['A', 'Servidor', 'Mio'],
    });
  });
});

describe('Graph: nunca una lista corta', () => {
  it('fetch omite solo el 404 y lanza con cualquier otro error', async () => {
    const answer = (status: number) => makeServer((request) => (
      request.url.endsWith('/c2') ? jsonResponse(status, {}) : jsonResponse(200, resource())
    ));
    const gone = graphSource(answer(404).http, async () => 'Bearer tok');
    const contacts = await gone.fetch(defaultBook, ['c2', 'c1']);
    assert.deepEqual(contacts.map((contact) => contact.remoteId), ['c1']);
    for (const [status, kind] of [[500, 'server'], [403, 'forbidden'], [400, 'protocol']] as const) {
      const failing = graphSource(answer(status).http, async () => 'Bearer tok');
      await rejectsWith(failing.fetch(defaultBook, ['c1', 'c2']), kind);
    }
    const noId = graphSource(async () => jsonResponse(200, { changeKey: 'x' }), async () => 'Bearer tok');
    await rejectsWith(noId.fetch(defaultBook, ['c1']), 'protocol');
  });

  it('listVersions lanza si falla la segunda página o un elemento no trae id', async () => {
    const pages: Array<[HttpResponse, string]> = [
      [jsonResponse(404, {}), 'notFound'],
      [jsonResponse(503, {}), 'server'],
      [jsonResponse(200, {}), 'protocol'],
      [jsonResponse(200, { value: [{ changeKey: 'x' }] }), 'protocol'],
    ];
    for (const [second, kind] of pages) {
      const server = makeServer((request) => (request.url.includes('$skiptoken=2')
        ? second
        : jsonResponse(200, { value: [resource()], '@odata.nextLink': `${BASE}/me/contacts?$skiptoken=2` })));
      const source = graphSource(server.http, async () => 'Bearer tok');
      await rejectsWith(source.listVersions(defaultBook), kind);
    }
  });
});

describe('Graph: elementos de listas', () => {
  it('los correos se emparejan por igualdad, parecido y orden conservando lo no modelado', async () => {
    const raw = resource({
      emailAddresses: [
        { name: 'Uno', address: 'uno@example.com', extra: 1 },
        { name: 'Dos', address: 'Dos@example.com', extra: 2 },
        { name: 'Tres', address: 'tres@example.com', extra: 3 },
      ],
    });
    const current = await readContact(raw);
    const emails = ['nuevo@example.com', 'dos@example.com', 'uno@example.com']
      .map((value) => ({ value, kind: 'other' as const, label: null }));
    const body = await patchOf(raw, current, { ...current.fields, emails });
    assert.deepEqual(body, {
      emailAddresses: [
        { name: 'Tres', address: 'nuevo@example.com', extra: 3 },
        { name: 'Dos', address: 'dos@example.com', extra: 2 },
        { name: 'Uno', address: 'uno@example.com', extra: 1 },
      ],
    });
  });

  it('un nombre que repetía la dirección no pasa a la dirección nueva', async () => {
    const raw = resource({ emailAddresses: [{ name: 'ana@example.com', address: 'ana@example.com' }] });
    const current = await readContact(raw);
    const body = await patchOf(raw, current, {
      ...current.fields,
      emails: [{ value: 'otra@example.com', kind: 'other', label: null }],
    });
    assert.deepEqual(body, { emailAddresses: [{ address: 'otra@example.com' }] });
  });

  it('las direcciones conservan lo no modelado aunque cambien de tipo o de texto', async () => {
    const raw = resource({
      homeAddress: { street: 'Casa', extra: 'h' },
      businessAddress: { street: 'Oficina', extra: 'w' },
    });
    const current = await readContact(raw);
    const [home, work] = current.fields.addresses;
    const body = await patchOf(raw, current, {
      ...current.fields,
      addresses: [{ ...home!, kind: 'other' }, { ...work!, street: 'Oficina 2' }],
    });
    const rest = { city: '', state: '', postalCode: '', countryOrRegion: '' };
    assert.deepEqual(body, {
      homeAddress: null,
      businessAddress: { ...rest, street: 'Oficina 2', extra: 'w' },
      otherAddress: { ...rest, street: 'Casa', extra: 'h' },
    });
  });
});

describe('Graph: contra pérdidas de datos', () => {
  const token = async () => 'Bearer tok';

  it('un listado 200 vacío o sin value es protocol', async () => {
    for (const body of ['', '{}']) {
      const source = graphSource(makeServer(() => jsonResponse(200, body)).http, token);
      await rejectsWith(source.listVersions(defaultBook), 'protocol');
      await rejectsWith(source.listBooks(), 'protocol');
    }
  });

  it('remove relee: versión distinta es conflict sin borrar', async () => {
    const server = makeServer(() => jsonResponse(200, resource({ changeKey: 'ck2' })));
    await rejectsWith(graphSource(server.http, token).remove(defaultBook, 'c1', 'ck1'), 'conflict');
    assert.deepEqual(server.calls.map((call) => call.method), ['GET']);
  });

  it('remove borra si la versión coincide y no lanza si ya no existe', async () => {
    const same = makeServer((request) => jsonResponse(200, request.method === 'GET' ? resource() : ''));
    await graphSource(same.http, token).remove(defaultBook, 'c1', 'ck1');
    assert.deepEqual(same.calls.map((call) => call.method), ['GET', 'DELETE']);
    const gone = makeServer(() => jsonResponse(404, {}));
    await graphSource(gone.http, token).remove(defaultBook, 'c1', 'ck1');
    assert.deepEqual(gone.calls.map((call) => call.method), ['GET']);
  });

  it('un fallo de authorization es network sin su mensaje; un SourceError pasa tal cual', async () => {
    const server = makeServer(() => jsonResponse(200, { value: [] }));
    const broken = graphSource(server.http, async () => {
      throw new Error('refresh eyJ.secreto rechazado');
    });
    await rejectsWith(broken.listVersions(defaultBook), 'network', (error) => {
      assert.equal(error.message.includes('secreto'), false);
    });
    const original = new SourceError('auth', 'Vuelve a conectar.');
    const expired = graphSource(server.http, async () => {
      throw original;
    });
    await assert.rejects(expired.listVersions(defaultBook), (error) => error === original);
    assert.equal(server.calls.length, 0);
  });
});
