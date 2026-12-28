import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { googleSource, GOOGLE_CONTACTS_SCOPES } from '../src/google/index.ts';
import { emptyFields, SourceError } from '../src/index.ts';
import type { ContactFields, HttpFn, HttpRequest, HttpResponse } from '../src/index.ts';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
  return { status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) };
}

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

const auth = async (): Promise<string> => 'Bearer token-secreto';

function contactFields(extra: Partial<ContactFields>): ContactFields {
  return { ...emptyFields(), ...extra };
}

function person(resourceName: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    resourceName,
    etag: `etag-${resourceName}`,
    metadata: { sources: [{ type: 'CONTACT', id: `id-${resourceName}` }] },
    ...extra,
  };
}

function assertSourceError(error: unknown, kind: string): SourceError {
  assert.equal(error instanceof SourceError, true);
  const sourceError = error as SourceError;
  assert.equal(sourceError.kind, kind);
  return sourceError;
}

function requestBody(req: HttpRequest | undefined): Record<string, unknown> {
  return JSON.parse(req?.body ?? '{}') as Record<string, unknown>;
}

function currentFromPerson(rawPerson: Record<string, unknown>, fields: ContactFields, photo: string | null = null) {
  return {
    remoteId: String(rawPerson['resourceName']),
    version: typeof rawPerson['etag'] === 'string' ? rawPerson['etag'] : null,
    raw: JSON.stringify(rawPerson),
    fields,
    photo,
  };
}

describe('googleSource: libros y alcance', () => {
  it('expone scopes y una sola libreta Contactos', async () => {
    assert.deepEqual([...GOOGLE_CONTACTS_SCOPES], [
      'https://www.googleapis.com/auth/contacts',
      'openid',
      'email',
    ]);
    const { http } = makeHttp(() => jsonResponse(500, {}));
    const source = googleSource(http, auth);
    const books = await source.listBooks();
    assert.equal(books.length, 1);
    assert.equal(books[0]?.remoteId, 'people/me');
    assert.equal(books[0]?.name, 'Contactos');
    assert.equal(books[0]?.capabilities.readOnly, false);
    assert.equal(books[0]?.capabilities.maxEmails, null);
    assert.equal(books[0]?.capabilities.birthdayWithoutYear, true);
  });
});

describe('criterio 4: dos páginas y fetch sin peticiones', () => {
  it('lista todas las páginas y fetch aprovecha lo listado', async () => {
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people/me/connections')) {
        if (url.searchParams.get('pageToken') === null) {
          return jsonResponse(200, {
            connections: [
              person('people/c1', { names: [{ displayName: 'Ana' }] }),
              person('people/c2', { names: [{ displayName: 'Beto' }] }),
            ],
            nextPageToken: 'pagina-2',
          });
        }
        if (url.searchParams.get('pageToken') === 'pagina-2') {
          return jsonResponse(200, {
            connections: [person('people/c3', { names: [{ displayName: 'Carla' }] })],
          });
        }
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const versions = await source.listVersions(book);
    assert.deepEqual([...versions.keys()], ['people/c1', 'people/c2', 'people/c3']);
    assert.equal(versions.get('people/c2'), 'etag-people/c2');
    assert.equal(calls.length, 2);

    const fetched = await source.fetch(book, ['people/c1', 'people/c2', 'people/c3']);
    assert.deepEqual(fetched.map((c) => c.remoteId), ['people/c1', 'people/c2', 'people/c3']);
    assert.equal(fetched[0]?.fields.displayName, 'Ana');
    assert.equal(calls.length, 2);
  });

  it('sin connections es libreta vacía; connections no lista da protocol', async () => {
    const empty = makeHttp(() => jsonResponse(200, {}));
    const emptySource = googleSource(empty.http, auth);
    const book = (await emptySource.listBooks())[0]!;
    const versions = await emptySource.listVersions(book);
    assert.equal(versions.size, 0);

    const bad = makeHttp(() => jsonResponse(200, { connections: {} }));
    const badSource = googleSource(bad.http, auth);
    await assert.rejects(badSource.listVersions(book), (error) => {
      assertSourceError(error, 'protocol');
      return true;
    });
  });

  it('fetch de lo que falta usa people:batchGet', async () => {
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people:batchGet')) {
        return jsonResponse(200, {
          responses: [{
            requestedResourceName: 'people/c9',
            person: person('people/c9', { names: [{ displayName: 'Nueve' }] }),
          }],
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const fetched = await source.fetch(book, ['people/c9']);
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0]?.fields.displayName, 'Nueve');
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0]!.url).searchParams.getAll('resourceNames')[0], 'people/c9');
  });

  it('batchGet usa requestedResourceName y lotes de 200', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `people/b${i + 1}`);
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people:batchGet')) {
        const names = url.searchParams.getAll('resourceNames');
        return jsonResponse(200, {
          responses: names.map((name) => ({
            requestedResourceName: name,
            person: person(name),
          })),
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const fetched = await source.fetch(book, ids);
    assert.equal(fetched.length, 201);
    assert.equal(calls.length, 2);
    assert.equal(new URL(calls[0]!.url).searchParams.getAll('resourceNames').length, 200);
    assert.equal(new URL(calls[1]!.url).searchParams.getAll('resourceNames').length, 1);
  });

  it('batchGet devuelve el remoteId del resourceName y encuentra por requestedResourceName', async () => {
    const { http } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people:batchGet')) {
        return jsonResponse(200, {
          responses: [{
            requestedResourceName: 'people/solicitado',
            person: person('people/real', { names: [{ displayName: 'Real' }] }),
          }],
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const fetched = await source.fetch(book, ['people/solicitado']);
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0]?.remoteId, 'people/real');
  });
});

describe('criterio 5: editar teléfono solo envía phoneNumbers y etag', () => {
  it('envía updatePersonFields=phoneNumbers, el etag y conserva el teléfono no tocado', async () => {
    const rawPhones = [
      { value: '111', type: 'mobile', formattedType: 'Móvil', metadata: { primary: true } },
      { value: '222', type: 'work' },
    ];
    const personC1 = person('people/c1', {
      names: [{ givenName: 'Ana', familyName: 'Pérez', displayName: 'Ana Pérez' }],
      phoneNumbers: rawPhones,
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
    });
    let patchRequest: HttpRequest | undefined;
    const { http } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        patchRequest = req;
        return jsonResponse(200, person('people/c1', {
          etag: 'e2',
          names: [{ givenName: 'Ana', familyName: 'Pérez', displayName: 'Ana Pérez' }],
          phoneNumbers: [
            { value: '111', type: 'mobile', formattedType: 'Móvil' },
            { value: '333', type: 'work' },
          ],
        }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    const next = structuredClone(current.fields);
    next.phones[1]!.value = '333';
    const updated = await source.update(book, current, next);
    assert.ok(patchRequest !== undefined);
    const patchUrl = new URL(patchRequest.url);
    assert.equal(patchUrl.searchParams.get('updatePersonFields'), 'phoneNumbers');
    const body = requestBody(patchRequest);
    assert.equal(body['etag'], 'etag-people/c1');
    assert.deepEqual(body['metadata'], personC1['metadata']);
    assert.equal('names' in body, false);
    const sentPhones = body['phoneNumbers'] as Array<Record<string, unknown>>;
    assert.equal(sentPhones.length, 2);
    assert.equal(sentPhones[0]?.['value'], '111');
    assert.equal(sentPhones[0]?.['formattedType'], 'Móvil');
    assert.deepEqual(sentPhones[0]?.['metadata'], { primary: true });
    assert.equal(sentPhones[1]?.['value'], '333');
    assert.equal(updated.fields.phones[1]?.value, '333');
    assert.equal(updated.version, 'e2');
  });

  it('un 400 que habla del etag da conflict y olvida la versión en memoria', async () => {
    const personC1 = person('people/c1', { names: [{ displayName: 'Ana' }] });
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        return jsonResponse(400, { error: { message: 'Request contains an invalid etag' } });
      }
      if (req.method === 'GET' && url.pathname.endsWith('/people:batchGet')) {
        return jsonResponse(200, {
          responses: [{ person: person('people/c1', { etag: 'e-nuevo', names: [{ displayName: 'Ana' }] }) }],
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    const next = structuredClone(current.fields);
    next.phones = [{ value: '999', kind: 'mobile', label: null }];
    await assert.rejects(source.update(book, current, next), (error) => {
      assertSourceError(error, 'conflict');
      return true;
    });
    const beforeFetch = calls.length;
    const refetched = await source.fetch(book, ['people/c1']);
    assert.equal(calls.length, beforeFetch + 1);
    assert.equal(new URL(calls[calls.length - 1]!.url).pathname.endsWith('/people:batchGet'), true);
    assert.equal(refetched[0]?.version, 'e-nuevo');
  });

  it('los campos devueltos se derivan de la respuesta de Google', async () => {
    const { http } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname.endsWith('/people:createContact')) {
        return jsonResponse(200, person('people/c1', {
          names: [{ displayName: 'Devuelto' }],
          phoneNumbers: [{ value: 'devuelto', type: 'mobile' }],
        }));
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        return jsonResponse(200, person('people/c1', {
          names: [{ displayName: 'Devuelto' }],
          phoneNumbers: [{ value: 'devuelto', type: 'mobile' }],
        }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const created = await source.create(book, contactFields({
      displayName: 'Pedido',
      phones: [{ value: 'pedido', kind: 'mobile', label: null }],
    }));
    assert.equal(created.fields.displayName, 'Devuelto');
    assert.equal(created.fields.phones[0]?.value, 'devuelto');
    const current = currentFromPerson(person('people/c1', {
      names: [{ displayName: 'Viejo' }],
      phoneNumbers: [{ value: 'viejo', type: 'mobile' }],
    }), contactFields({
      displayName: 'Viejo',
      phones: [{ value: 'viejo', kind: 'mobile', label: null }],
    }));
    const updated = await source.update(book, current, contactFields({
      displayName: 'Pedido',
      phones: [{ value: 'pedido', kind: 'mobile', label: null }],
    }));
    assert.equal(updated.fields.displayName, 'Devuelto');
    assert.equal(updated.fields.phones[0]?.value, 'devuelto');
  });
});

describe('mapa de nombres, elementos originales y cumpleaños', () => {
  it('displayName no se envía; usa unstructuredName cuando corresponde', async () => {
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname.endsWith('/people:createContact')) {
        return jsonResponse(200, person('people/c1', { names: [{ displayName: 'Creado' }] }));
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        return jsonResponse(200, person('people/c1', { names: [{ displayName: 'Nuevo' }] }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.create(book, contactFields({ givenName: 'Ana', familyName: 'Pérez', displayName: 'Ana Pérez' }));
    await source.create(book, contactFields({ displayName: 'Solo visible' }));
    const createBodies = calls.filter((call) => call.method === 'POST').map(requestBody);
    const firstNames = createBodies[0]?.['names'] as Array<Record<string, unknown>>;
    assert.equal(firstNames.length, 1);
    assert.equal(firstNames[0]?.['givenName'], 'Ana');
    assert.equal(firstNames[0]?.['familyName'], 'Pérez');
    assert.equal('displayName' in firstNames[0]!, false);
    const secondNames = createBodies[1]?.['names'] as Array<Record<string, unknown>>;
    assert.deepEqual(secondNames, [{ unstructuredName: 'Solo visible' }]);

    const basePerson = person('people/c1', {
      names: [{ displayName: 'Ana Pérez', unstructuredName: 'Ana Pérez', middleName: 'María', honorificPrefix: 'Dra.' }],
    });
    const current = currentFromPerson(basePerson, contactFields({ displayName: 'Ana Pérez' }));
    const patchStart = calls.length;
    const next = structuredClone(current.fields);
    next.displayName = 'Ana Nueva';
    await source.update(book, current, next);
    const patch = calls.slice(patchStart).find((call) => call.method === 'PATCH');
    const names = requestBody(patch)['names'] as Array<Record<string, unknown>>;
    assert.deepEqual(names, [{ unstructuredName: 'Ana Nueva', middleName: 'María', honorificPrefix: 'Dra.' }]);
  });

  it('al editar elementos se clona el original y se conservan sus propiedades', async () => {
    const raw = person('people/c1', {
      names: [{
        givenName: 'Ana',
        familyName: 'Pérez',
        displayName: 'Ana Pérez',
        middleName: 'María',
        honorificPrefix: 'Dra.',
      }],
      organizations: [{
        name: 'Acme',
        department: 'Ventas',
        title: 'Jefa',
        location: 'Madrid',
        startDate: { year: 2020 },
      }],
      phoneNumbers: [
        { value: '111', type: 'mobile', formattedType: 'Móvil', metadata: { primary: true } },
        { value: '222', type: 'work' },
      ],
      addresses: [{
        streetAddress: 'Calle 1',
        city: 'Madrid',
        region: 'MD',
        postalCode: '28001',
        country: 'ES',
        type: 'home',
        poBox: '123',
        extendedAddress: '2A',
        location: { lat: 40.4 },
        metadata: { primary: true },
      }],
    });
    const current = currentFromPerson(raw, contactFields({
      givenName: 'Ana',
      familyName: 'Pérez',
      displayName: 'Ana Pérez',
      company: 'Acme',
      department: 'Ventas',
      jobTitle: 'Jefa',
      phones: [
        { value: '111', kind: 'mobile', label: null },
        { value: '222', kind: 'work', label: null },
      ],
      addresses: [{
        street: 'Calle 1',
        city: 'Madrid',
        region: 'MD',
        postalCode: '28001',
        country: 'ES',
        kind: 'home',
        label: null,
      }],
    }));
    let patchRequest: HttpRequest | undefined;
    const { http } = makeHttp((req) => {
      if (req.method === 'PATCH') {
        patchRequest = req;
        return jsonResponse(200, person('people/c1'));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const next = structuredClone(current.fields);
    next.givenName = 'Anita';
    next.company = 'Acme 2';
    next.phones[0]!.value = '999';
    next.addresses[0]!.city = 'Toledo';
    await source.update(book, current, next);
    const body = requestBody(patchRequest);
    const names = body['names'] as Array<Record<string, unknown>>;
    assert.equal(names[0]?.['givenName'], 'Anita');
    assert.equal(names[0]?.['familyName'], 'Pérez');
    assert.equal(names[0]?.['middleName'], 'María');
    assert.equal(names[0]?.['honorificPrefix'], 'Dra.');
    assert.equal('displayName' in names[0]!, false);
    const organizations = body['organizations'] as Array<Record<string, unknown>>;
    assert.equal(organizations[0]?.['name'], 'Acme 2');
    assert.equal(organizations[0]?.['department'], 'Ventas');
    assert.equal(organizations[0]?.['title'], 'Jefa');
    assert.equal(organizations[0]?.['location'], 'Madrid');
    assert.deepEqual(organizations[0]?.['startDate'], { year: 2020 });
    const phones = body['phoneNumbers'] as Array<Record<string, unknown>>;
    assert.equal(phones[0]?.['value'], '999');
    assert.equal(phones[0]?.['formattedType'], 'Móvil');
    assert.deepEqual(phones[0]?.['metadata'], { primary: true });
    const addresses = body['addresses'] as Array<Record<string, unknown>>;
    assert.equal(addresses[0]?.['city'], 'Toledo');
    assert.equal(addresses[0]?.['streetAddress'], 'Calle 1');
    assert.equal(addresses[0]?.['poBox'], '123');
    assert.equal(addresses[0]?.['extendedAddress'], '2A');
    assert.deepEqual(addresses[0]?.['location'], { lat: 40.4 });
    assert.deepEqual(addresses[0]?.['metadata'], { primary: true });
  });

  it('birthdays sustituye al anterior con un solo elemento', async () => {
    const raw = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      birthdays: [
        { date: { year: 2000, month: 1, day: 2 }, metadata: { primary: true } },
        { date: { month: 3, day: 4 } },
      ],
    });
    const current = currentFromPerson(raw, contactFields({
      displayName: 'Ana',
      birthday: { year: 2000, month: 1, day: 2 },
    }));
    let patchRequest: HttpRequest | undefined;
    const { http } = makeHttp((req) => {
      if (req.method === 'PATCH') {
        patchRequest = req;
        return jsonResponse(200, person('people/c1', { names: [{ displayName: 'Ana' }] }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const next = structuredClone(current.fields);
    next.birthday = { year: null, month: 5, day: 6 };
    await source.update(book, current, next);
    const birthdays = requestBody(patchRequest)['birthdays'] as Array<Record<string, unknown>>;
    assert.equal(birthdays.length, 1);
    assert.deepEqual(birthdays[0]?.['date'], { month: 5, day: 6 });
    assert.deepEqual(birthdays[0]?.['metadata'], { primary: true });
  });

  it('conserva elementos no entendidos de la lista enviada', async () => {
    const raw = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      phoneNumbers: [
        { value: '111', type: 'mobile', formattedType: 'Móvil' },
        { desconocido: true },
      ],
    });
    const current = currentFromPerson(raw, contactFields({
      displayName: 'Ana',
      phones: [{ value: '111', kind: 'mobile', label: null }],
    }));
    let patchRequest: HttpRequest | undefined;
    const { http } = makeHttp((req) => {
      if (req.method === 'PATCH') {
        patchRequest = req;
        return jsonResponse(200, person('people/c1'));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const next = structuredClone(current.fields);
    next.phones[0]!.value = '222';
    await source.update(book, current, next);
    const phones = requestBody(patchRequest)['phoneNumbers'] as Array<Record<string, unknown>>;
    assert.equal(phones[0]?.['value'], '222');
    assert.equal(phones[0]?.['formattedType'], 'Móvil');
    assert.deepEqual(phones[1], { desconocido: true });
  });
});

describe('criterio 6: grupos', () => {
  it('añadir a un grupo inexistente lo crea y luego lo asigna, y relee la persona', async () => {
    const personC1 = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
    });
    const reread = person('people/c1', {
      etag: 'e2',
      names: [{ displayName: 'Ana' }],
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g-nuevo' } },
      ],
    });
    let personGets = 0;
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
        personGets += 1;
        return jsonResponse(200, personGets === 1 ? personC1 : reread);
      }
      if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, {
          contactGroups: [
            { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/starred', name: 'Starred', groupType: 'SYSTEM' },
          ],
        });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, { resourceName: 'contactGroups/g-nuevo', name: 'Nuevo', groupType: 'USER_CONTACT_GROUP' });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/contactGroups/g-nuevo/members:modify')) {
        return jsonResponse(200, {});
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.groups, []);
    const next = structuredClone(current.fields);
    next.groups = ['Nuevo'];
    const updated = await source.update(book, current, next);
    assert.deepEqual(updated.fields.groups, ['Nuevo']);
    assert.equal(updated.version, 'e2');
    const sinceList = calls.slice(1).map((call) => ({
      method: call.method,
      path: new URL(call.url).pathname,
      body: call.body === undefined ? undefined : JSON.parse(call.body),
    }));
    assert.equal(sinceList.some((call) => call.method === 'PATCH'), false);
    assert.equal(sinceList[0]?.path.endsWith('/people/c1'), true);
    assert.equal(sinceList[1]?.path.endsWith('/contactGroups'), true);
    assert.deepEqual(sinceList[2]?.body, { contactGroup: { name: 'Nuevo' } });
    assert.equal(sinceList[3]?.path.endsWith('/contactGroups/g-nuevo/members:modify'), true);
    assert.deepEqual(sinceList[3]?.body, { resourceNamesToAdd: ['people/c1'] });
    assert.equal(sinceList[4]?.path.endsWith('/people/c1'), true);
    assert.equal(sinceList[4]?.method, 'GET');
  });

  it('quitar un grupo no toca myContacts', async () => {
    const personC1 = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g1' } },
      ],
    });
    const reread = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
    });
    const groupsBody = {
      contactGroups: [
        { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
        { resourceName: 'contactGroups/g1', name: 'Amigos', groupType: 'USER_CONTACT_GROUP' },
        { resourceName: 'contactGroups/starred', name: 'Starred', groupType: 'SYSTEM' },
      ],
    };
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
        const modified = calls.some((call) => call.url.endsWith('/members:modify'));
        return jsonResponse(200, modified ? reread : personC1);
      }
      if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, groupsBody);
      }
      if (req.method === 'POST' && url.pathname.endsWith('/contactGroups/g1/members:modify')) {
        return jsonResponse(200, {});
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.groups, ['Amigos']);
    const next = structuredClone(current.fields);
    next.groups = [];
    const updated = await source.update(book, current, next);
    assert.deepEqual(updated.fields.groups, []);
    const modifyCalls = calls.filter((call) => new URL(call.url).pathname.endsWith('/members:modify'));
    assert.equal(modifyCalls.length, 1);
    assert.equal(new URL(modifyCalls[0]!.url).pathname.endsWith('/contactGroups/g1/members:modify'), true);
    assert.deepEqual(JSON.parse(modifyCalls[0]!.body ?? '{}'), { resourceNamesToRemove: ['people/c1'] });
    assert.equal(calls.some((call) => call.url.includes('myContacts') && call.method === 'POST'), false);
    assert.equal(calls.some((call) => call.method === 'PATCH'), false);
  });

  it('muestra los grupos del usuario y Destacados, pero no myContacts', async () => {
    const personC1 = person('people/c1', {
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/starred' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g1' } },
      ],
    });
    const { http } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, {
          contactGroups: [
            { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/starred', name: 'Starred', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/g1', name: 'Amigos', groupType: 'USER_CONTACT_GROUP' },
          ],
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.groups, ['Destacados', 'Amigos']);
  });

  it('paginación de contactGroups', async () => {
    const personC1 = person('people/c1', {
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/g2' } }],
    });
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (url.pathname.endsWith('/contactGroups')) {
        if (url.searchParams.get('pageToken') === null) {
          return jsonResponse(200, {
            contactGroups: [{ resourceName: 'contactGroups/g1', name: 'Amigos', groupType: 'USER_CONTACT_GROUP' }],
            nextPageToken: 'g-pagina-2',
          });
        }
        return jsonResponse(200, {
          contactGroups: [{ resourceName: 'contactGroups/g2', name: 'Amigos2', groupType: 'USER_CONTACT_GROUP' }],
        });
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.groups, ['Amigos2']);
    assert.equal(calls.length, 3);
  });

  it('un grupo de usuario llamado Destacados no suplanta a starred', async () => {
    const personC1 = person('people/c1', {
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/starred' } },
      ],
    });
    const reread = person('people/c1', {
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
    });
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
        return jsonResponse(200, { connections: [personC1] });
      }
      if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
        const modified = calls.some((call) => call.url.endsWith('/members:modify'));
        return jsonResponse(200, modified ? reread : personC1);
      }
      if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, {
          contactGroups: [
            { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/starred', name: 'Starred', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/g-dest', name: 'Destacados', groupType: 'USER_CONTACT_GROUP' },
          ],
        });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/members:modify')) {
        return jsonResponse(200, {});
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.groups, ['Destacados']);
    const next = structuredClone(current.fields);
    next.groups = [];
    await source.update(book, current, next);
    const modify = calls.find((call) => call.method === 'POST' && new URL(call.url).pathname.endsWith('/members:modify'));
    assert.equal(new URL(modify!.url).pathname.endsWith('/contactGroups/starred/members:modify'), true);
    assert.equal(calls.some((call) => call.method === 'POST' && call.url.includes('g-dest')), false);
  });

  it('members:modify con elementos no aplicados lanza SourceError', async () => {
    for (const failureBody of [
      { notFoundResourceNames: ['people/c1'] },
      { canNotRemoveLastContactGroupResourceNames: ['contactGroups/g1'] },
    ]) {
      const personC1 = person('people/c1', {
        memberships: [
          { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
          { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g1' } },
        ],
      });
      const { http } = makeHttp((req) => {
        const url = new URL(req.url);
        if (req.method === 'GET' && url.pathname.endsWith('/people/me/connections')) {
          return jsonResponse(200, { connections: [personC1] });
        }
        if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
          return jsonResponse(200, personC1);
        }
        if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
          return jsonResponse(200, {
            contactGroups: [
              { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
              { resourceName: 'contactGroups/g1', name: 'Amigos', groupType: 'USER_CONTACT_GROUP' },
            ],
          });
        }
        if (req.method === 'POST' && url.pathname.endsWith('/members:modify')) {
          return jsonResponse(200, failureBody);
        }
        return jsonResponse(500, {});
      });
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      await source.listVersions(book);
      const current = (await source.fetch(book, ['people/c1']))[0]!;
      const next = structuredClone(current.fields);
      next.groups = [];
      await assert.rejects(source.update(book, current, next), (error) => {
        assertSourceError(error, 'protocol');
        return true;
      });
    }
  });
});

describe('criterio 9: errores comunes', () => {
  it('401 da auth sin escribir el token en el mensaje', async () => {
    const { http } = makeHttp(() => jsonResponse(401, { error: { message: 'invalid credentials' } }));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await assert.rejects(source.listVersions(book), (error) => {
      const sourceError = assertSourceError(error, 'auth');
      assert.equal(sourceError.status, 401);
      assert.equal(sourceError.message.includes('token-secreto'), false);
      return true;
    });
  });

  it('429 con Retry-After: 30 da 30000 ms', async () => {
    const { http } = makeHttp(() => jsonResponse(429, {}, { 'retry-after': '30' }));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await assert.rejects(source.listVersions(book), (error) => {
      const sourceError = assertSourceError(error, 'rateLimit');
      assert.equal(sourceError.status, 429);
      assert.equal(sourceError.retryAfterMs, 30000);
      return true;
    });
  });

  it('nextLink a otro host o puerto da protocol y no se sigue', async () => {
    for (const link of [
      'https://otro.example.com/v1/people/me/connections?pageToken=x',
      'https://people.googleapis.com:8443/v1/people/me/connections?pageToken=x',
    ]) {
      const { http, calls } = makeHttp(() => jsonResponse(200, { connections: [], nextLink: link }));
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      await assert.rejects(source.listVersions(book), (error) => {
        assertSourceError(error, 'protocol');
        return true;
      });
      assert.equal(calls.length, 1);
    }
  });

  it('clasifica 403, 404, 409, 412, 5xx y fallo de red', async () => {
    const cases: Array<[number | 'network', string]> = [
      [403, 'forbidden'],
      [404, 'notFound'],
      [409, 'conflict'],
      [412, 'conflict'],
      [503, 'server'],
      ['network', 'network'],
    ];
    for (const [status, kind] of cases) {
      const { http } = makeHttp(() => {
        if (status === 'network') throw new Error('sin red');
        return jsonResponse(status, {});
      });
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      await assert.rejects(source.listVersions(book), (error) => {
        assertSourceError(error, kind);
        return true;
      });
    }
  });

  it('un 403 dice el motivo que da Google', async () => {
    const cases: Array<[string | null, RegExp]> = [
      ['SERVICE_DISABLED', /People API no está habilitada/],
      ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', /marca la casilla de los contactos/],
      [null, /Google denegó el acceso/],
    ];
    for (const [reason, message] of cases) {
      const details = reason === null ? [] : [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }];
      const { http } = makeHttp(() => jsonResponse(403, { error: { code: 403, status: 'PERMISSION_DENIED', details } }));
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      await assert.rejects(source.listVersions(book), message);
    }
  });
});

describe('googleSource: creación, borrado, cola y force', () => {
  it('create envía los grupos con myContacts en el propio createContact', async () => {
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, { contactGroups: [] });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, { resourceName: 'contactGroups/g-nuevo', name: 'Nuevo' });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/people:createContact')) {
        return jsonResponse(200, person('people/c1', {
          names: [{ displayName: 'Ana' }],
          memberships: requestBody(req)['memberships'],
        }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const created = await source.create(book, contactFields({
      givenName: 'Ana',
      familyName: 'Pérez',
      displayName: 'Ana Pérez',
      groups: ['Nuevo'],
    }));
    assert.equal(created.remoteId, 'people/c1');
    assert.deepEqual(created.fields.groups, ['Nuevo']);
    const paths = calls.map((call) => `${call.method} ${new URL(call.url).pathname}`);
    assert.deepEqual(paths, [
      'GET /v1/contactGroups',
      'POST /v1/contactGroups',
      'POST /v1/people:createContact',
    ]);
    const createBody = requestBody(calls[2]);
    assert.deepEqual(createBody['names'], [{ givenName: 'Ana', familyName: 'Pérez' }]);
    assert.deepEqual(createBody['memberships'], [
      { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
      { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g-nuevo' } },
    ]);
  });

  it('remove borra por :deleteContact y un 404 no lanza', async () => {
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'DELETE' && url.pathname.endsWith('/people/c1:deleteContact')) {
        return { status: 204, headers: {}, body: '' };
      }
      if (req.method === 'DELETE' && url.pathname.endsWith('/people/c2:deleteContact')) {
        return jsonResponse(404, {});
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.remove(book, 'people/c1', null);
    await source.remove(book, 'people/c2', null);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.method, 'DELETE');
    assert.equal(new URL(calls[0]!.url).pathname.endsWith('/people/c1:deleteContact'), true);
  });

  it('force traslada los cambios a lo releído y funde los grupos', async () => {
    const currentPerson = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      phoneNumbers: [{ value: '111', type: 'mobile' }],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
    });
    const freshPerson = person('people/c1', {
      etag: 'e2',
      names: [{ displayName: 'Ana' }],
      phoneNumbers: [
        { value: '111', type: 'mobile' },
        { value: '222', type: 'work' },
      ],
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g-servidor' } },
      ],
    });
    const reread = person('people/c1', {
      etag: 'e4',
      names: [{ displayName: 'Ana' }],
      phoneNumbers: [
        { value: '999', type: 'mobile' },
        { value: '222', type: 'work' },
      ],
      memberships: [
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g-servidor' } },
        { contactGroupMembership: { contactGroupResourceName: 'contactGroups/g-nuevo' } },
      ],
    });
    let patchRequest: HttpRequest | undefined;
    let personGets = 0;
    const { http } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
        personGets += 1;
        return jsonResponse(200, personGets === 1 ? freshPerson : reread);
      }
      if (req.method === 'GET' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, {
          contactGroups: [
            { resourceName: 'contactGroups/myContacts', name: 'Mis contactos', groupType: 'SYSTEM' },
            { resourceName: 'contactGroups/g-servidor', name: 'Servidor', groupType: 'USER_CONTACT_GROUP' },
          ],
        });
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        patchRequest = req;
        return jsonResponse(200, person('people/c1', { etag: 'e3' }));
      }
      if (req.method === 'POST' && url.pathname.endsWith('/contactGroups')) {
        return jsonResponse(200, { resourceName: 'contactGroups/g-nuevo', name: 'Nuevo', groupType: 'USER_CONTACT_GROUP' });
      }
      if (req.method === 'POST' && url.pathname.endsWith('/members:modify')) {
        return jsonResponse(200, {});
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const current = currentFromPerson(currentPerson, contactFields({
      displayName: 'Ana',
      phones: [{ value: '111', kind: 'mobile', label: null }],
    }));
    const next = contactFields({
      displayName: 'Ana',
      phones: [{ value: '999', kind: 'mobile', label: null }],
      groups: ['Nuevo'],
    });
    const updated = await source.update(book, current, next, { force: true });
    const body = requestBody(patchRequest);
    assert.equal(body['etag'], 'e2');
    const sentPhones = body['phoneNumbers'] as Array<Record<string, unknown>>;
    // Se conserva el teléfono que añadió el servidor (rebaseFields).
    assert.deepEqual(sentPhones.map((item) => item['value']), ['222', '999']);
    assert.deepEqual(updated.fields.groups, ['Servidor', 'Nuevo']);
    assert.equal(updated.version, 'e4');
  });

  it('un raw corrupto da protocol sin hacer ninguna petición', async () => {
    const { http, calls } = makeHttp(() => jsonResponse(500, {}));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const current = {
      remoteId: 'people/c1',
      version: 'e1',
      raw: '{roto',
      fields: contactFields({ displayName: 'Ana' }),
      photo: null,
    };
    await assert.rejects(source.update(book, current, current.fields), (error) => {
      assertSourceError(error, 'protocol');
      return true;
    });
    assert.equal(calls.length, 0);
  });

  it('update usa el resourceName devuelto por la respuesta', async () => {
    const { http } = makeHttp((req) => {
      if (req.method === 'PATCH') {
        return jsonResponse(200, person('people/c-otro', { names: [{ displayName: 'Ana' }] }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const current = currentFromPerson(person('people/c1', { names: [{ displayName: 'Ana' }] }), contactFields({
      displayName: 'Ana',
    }));
    const next = structuredClone(current.fields);
    next.nickname = 'Anita';
    const updated = await source.update(book, current, next);
    assert.equal(updated.remoteId, 'people/c-otro');
  });

  it('las escrituras se encadenan en cola y un fallo no la rompe', async () => {
    let active = 0;
    let maxActive = 0;
    let createCalls = 0;
    const http: HttpFn = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      createCalls += 1;
      if (createCalls === 1) return jsonResponse(500, {});
      return jsonResponse(200, person('people/c2', { names: [{ displayName: 'Dos' }] }));
    };
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const results = await Promise.allSettled([
      source.create(book, contactFields({ displayName: 'Uno' })),
      source.create(book, contactFields({ displayName: 'Dos' })),
    ]);
    assert.equal(maxActive, 1);
    assert.equal(results[0]?.status, 'rejected');
    assert.equal(results[1]?.status, 'fulfilled');
    if (results[1]?.status === 'fulfilled') {
      assert.equal(results[1].value.remoteId, 'people/c2');
    }
  });
});

describe('googleSource: mapeo adicional', () => {
  it('foto predeterminada da null y cumpleaños sin año se admite', async () => {
    const personC1 = person('people/c1', {
      names: [{ displayName: 'Ana' }],
      birthdays: [{ date: { month: 3, day: 4 } }],
      photos: [{ url: 'https://example.com/default.png', default: true }],
    });
    const personC2 = person('people/c2', {
      names: [{ displayName: 'Beto' }],
      photos: [{ url: 'https://example.com/foto.jpg' }],
    });
    const { http } = makeHttp(() => jsonResponse(200, { connections: [personC1, personC2] }));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const [c1, c2] = await source.fetch(book, ['people/c1', 'people/c2']);
    assert.equal(c1?.photo, null);
    assert.deepEqual(c1?.fields.birthday, { year: null, month: 3, day: 4 });
    assert.equal(c2?.photo, 'https://example.com/foto.jpg');
  });

  it('force relee la persona antes de actualizar con el etag nuevo', async () => {
    const currentPerson = person('people/c1', { names: [{ displayName: 'Vieja' }], etag: 'e1' });
    const freshPerson = person('people/c1', { names: [{ displayName: 'Nueva' }], etag: 'e2' });
    let patchEtag: unknown;
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (req.method === 'GET' && url.pathname.endsWith('/people/c1')) {
        return jsonResponse(200, freshPerson);
      }
      if (req.method === 'PATCH' && url.pathname.endsWith('/people/c1:updateContact')) {
        const body = requestBody(req);
        patchEtag = body['etag'];
        return jsonResponse(200, person('people/c1', { etag: 'e3', names: [{ displayName: 'Final' }] }));
      }
      return jsonResponse(500, {});
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const current = currentFromPerson(currentPerson, contactFields({ displayName: 'Vieja' }));
    const result = await source.update(book, current, contactFields({ displayName: 'Final' }), { force: true });
    assert.equal(patchEtag, 'e2');
    assert.equal(result.fields.displayName, 'Final');
    assert.equal(calls.length, 2);
  });
});

const MY = { contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } };

function membership(id: string): Record<string, unknown> {
  return { contactGroupMembership: { contactGroupResourceName: `contactGroups/${id}` } };
}

function userGroups(names: Record<string, string>): HttpResponse {
  return jsonResponse(200, {
    contactGroups: Object.entries(names).map(([id, name]) =>
      ({ resourceName: `contactGroups/${id}`, name, groupType: 'USER_CONTACT_GROUP' })),
  });
}

/** Edita `raw` con un servidor que responde al PATCH y devuelve el cuerpo enviado. */
async function sentUpdate(
  raw: Record<string, unknown>,
  before: Partial<ContactFields>,
  after: Partial<ContactFields>,
  fresh?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { http, calls } = makeHttp((req) => {
    if (req.method === 'PATCH') return jsonResponse(200, person('people/c1'));
    return jsonResponse(200, fresh ?? raw);
  });
  const source = googleSource(http, auth);
  const book = (await source.listBooks())[0]!;
  await source.update(book, currentFromPerson(raw, contactFields(before)), contactFields(after),
    { force: fresh !== undefined });
  return requestBody(calls.find((call) => call.method === 'PATCH'));
}

function address(street: string, city: string, kind: 'home' | 'work' = 'home') {
  return { street, city, region: '', postalCode: '', country: '', kind, label: null };
}

describe('emparejamiento de elementos con sus originales', () => {
  it('no empareja por índice aunque los campos vengan en otro orden que el raw', async () => {
    const raw = person('people/c1', {
      phoneNumbers: [{ value: '111', type: 'mobile', extra: 'uno' }, { value: '222', type: 'work', extra: 'dos' }],
    });
    const phones = [
      { value: '222', kind: 'work' as const, label: null },
      { value: '111', kind: 'mobile' as const, label: null },
    ];
    const body = await sentUpdate(raw, { phones }, { phones: [{ ...phones[0]!, value: '333' }, phones[1]!] });
    const sent = body['phoneNumbers'] as Array<Record<string, unknown>>;
    assert.deepEqual(sent.map((item) => [item['value'], item['extra']]), [['333', 'dos'], ['111', 'uno']]);
  });

  it('borrar la dirección 1 y editar la 2 conserva los datos de la 2', async () => {
    const raw = person('people/c1', {
      addresses: [
        { streetAddress: 'Uno', city: 'Madrid', type: 'home', poBox: 'P1' },
        { streetAddress: 'Dos', city: 'Toledo', type: 'home', poBox: 'P2' },
      ],
    });
    const body = await sentUpdate(raw,
      { addresses: [address('Uno', 'Madrid'), address('Dos', 'Toledo')] },
      { addresses: [address('Dos bis', 'Toledo')] });
    const sent = body['addresses'] as Array<Record<string, unknown>>;
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.['poBox'], 'P2');
    assert.equal(sent[0]?.['streetAddress'], 'Dos bis');
  });

  it('respeta el orden pedido', async () => {
    const raw = person('people/c1', { urls: [{ value: 'a', type: 'home' }, { value: 'b', type: 'work' }] });
    const urls = [{ value: 'a', kind: 'home' as const, label: null }, { value: 'b', kind: 'work' as const, label: null }];
    const body = await sentUpdate(raw, { urls }, { urls: [urls[1]!, urls[0]!] });
    assert.deepEqual((body['urls'] as Array<Record<string, unknown>>).map((item) => item['value']), ['b', 'a']);
  });

  it('formattedValue solo hace de calle sin campos estructurados, y editarlo no lo pierde', async () => {
    const raw = person('people/c1', {
      addresses: [{ city: 'Lugo', formattedValue: 'Lugo' }, { formattedValue: 'Plaza Mayor 1', type: 'work' }],
    });
    const { http } = makeHttp(() => jsonResponse(200, { connections: [raw] }));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.listVersions(book);
    const current = (await source.fetch(book, ['people/c1']))[0]!;
    assert.deepEqual(current.fields.addresses.map((item) => item.street), ['', 'Plaza Mayor 1']);
    const addresses = structuredClone(current.fields.addresses);
    addresses[1]!.city = 'Soria';
    const body = await sentUpdate(raw, { addresses: current.fields.addresses }, { addresses });
    const sent = body['addresses'] as Array<Record<string, unknown>>;
    assert.equal(sent[1]?.['streetAddress'], 'Plaza Mayor 1');
    assert.equal('formattedValue' in sent[1]!, false);
  });

  it('con force la organización se localiza por contenido', async () => {
    const raw = person('people/c1', { organizations: [{ name: 'Acme', title: 'Jefa' }] });
    const fresh = person('people/c1', {
      organizations: [{ name: 'Nueva', title: 'Socia' }, { name: 'Acme', title: 'Jefa' }],
    });
    const body = await sentUpdate(raw,
      { company: 'Acme', jobTitle: 'Jefa' }, { company: 'Acme', jobTitle: 'Directora' }, fresh);
    assert.deepEqual(body['organizations'], [{ name: 'Nueva', title: 'Socia' }, { name: 'Acme', title: 'Directora' }]);
  });
});

describe('nombres y notas únicos', () => {
  it('lee y envía solo el elemento de fuente CONTACT', async () => {
    const element = (type: string, extra: Record<string, unknown>) => ({ ...extra, metadata: { source: { type } } });
    const raw = person('people/c1', {
      names: [
        { ...element('PROFILE', { givenName: 'Perfil' }), metadata: { primary: true, source: { type: 'PROFILE' } } },
        element('CONTACT', { givenName: 'Ana' }),
      ],
      biographies: [element('PROFILE', { value: 'perfil' }), element('CONTACT', { value: 'mía' })],
    });
    const body = await sentUpdate(raw,
      { givenName: 'Ana', notes: 'mía' }, { givenName: 'Anita', notes: 'nueva' });
    const names = body['names'] as Array<Record<string, unknown>>;
    const notes = body['biographies'] as Array<Record<string, unknown>>;
    assert.deepEqual(names.map((item) => item['givenName']), ['Anita']);
    assert.deepEqual(names[0]?.['metadata'], { source: { type: 'CONTACT' } });
    assert.deepEqual(notes[0]?.['metadata'], { source: { type: 'CONTACT' } });
    assert.deepEqual(notes.map((item) => item['value']), ['nueva']);
  });
});

describe('conflictos y lectura incompleta', () => {
  it('un 400 failedPrecondition o FAILED_PRECONDITION es conflict', async () => {
    for (const reason of [{ errors: [{ reason: 'failedPrecondition' }] }, { status: 'FAILED_PRECONDITION' }]) {
      const { http } = makeHttp(() => jsonResponse(400, { error: reason }));
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      await assert.rejects(source.listVersions(book), (error) => {
        assertSourceError(error, 'conflict');
        return true;
      });
    }
  });

  it('un cambio solo de grupos con versión vieja da conflict sin escribir', async () => {
    const raw = person('people/c1', { memberships: [MY] });
    const { http, calls } = makeHttp(() => jsonResponse(200, { ...raw, etag: 'otro' }));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await assert.rejects(
      source.update(book, currentFromPerson(raw, contactFields({})), contactFields({ groups: ['Destacados'] })),
      (error) => {
        assertSourceError(error, 'conflict');
        return true;
      });
    assert.equal(calls.every((call) => call.method === 'GET'), true);
  });

  it('batchGet omite solo lo no encontrado', async () => {
    const run = async (responses: unknown[]) => {
      const { http } = makeHttp(() => jsonResponse(200, { responses }));
      const source = googleSource(http, auth);
      const book = (await source.listBooks())[0]!;
      return source.fetch(book, ['people/a', 'people/b']);
    };
    const found = { requestedResourceName: 'people/a', person: person('people/a') };
    for (const gone of [{ httpStatusCode: 404 }, { status: { code: 5 } }]) {
      const result = await run([found, { requestedResourceName: 'people/b', ...gone }]);
      assert.deepEqual(result.map((item) => item.remoteId), ['people/a']);
    }
    await assert.rejects(run([found, { requestedResourceName: 'people/b', status: { code: 13 } }]),
      (error) => Boolean(assertSourceError(error, 'server')));
    await assert.rejects(run([found, { requestedResourceName: 'people/b', httpStatusCode: 500 }]),
      (error) => Boolean(assertSourceError(error, 'server')));
    await assert.rejects(run([found]), (error) => Boolean(assertSourceError(error, 'protocol')));
  });
});

describe('quitar un grupo renombrado en Google', () => {
  const remove = async (ids: string[], seen: string[], kept: string[], names: Record<string, string>) => {
    const raw = person('people/c1', { memberships: [MY, ...ids.map(membership)] });
    const { http, calls } = makeHttp((req) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith('/contactGroups')) return userGroups(names);
      if (req.method === 'POST') return jsonResponse(200, {});
      return jsonResponse(200, raw);
    });
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    await source.update(book, currentFromPerson(raw, contactFields({ groups: seen })),
      contactFields({ groups: kept }));
    return calls.filter((call) => call.method === 'POST').map((call) => new URL(call.url).pathname);
  };

  it('lo quita por el resourceName de memberships', async () => {
    assert.deepEqual(await remove(['g1'], ['Amigos'], [], { g1: 'Colegas' }),
      ['/v1/contactGroups/g1/members:modify']);
  });

  it('si no se sabe cuál es, lanza sin escribir; un grupo borrado no hace nada', async () => {
    await assert.rejects(
      remove(['g1', 'g2'], ['Amigos', 'Club'], ['Club'], { g1: 'Colegas', g2: 'Peña' }),
      (error) => Boolean(assertSourceError(error, 'protocol')));
    assert.deepEqual(await remove(['g1'], ['Amigos'], [], {}), []);
  });
});

describe('storedFields', () => {
  it('devuelve los campos como se releerían, sin red', async () => {
    const { http, calls } = makeHttp(() => jsonResponse(500, {}));
    const source = googleSource(http, auth);
    const book = (await source.listBooks())[0]!;
    const stored = source.storedFields(book, contactFields({
      givenName: 'Ana',
      familyName: 'Pérez',
      displayName: 'Otra',
      phones: [{ value: '1', kind: 'custom', label: ' ' }, { value: '', kind: 'home', label: null }],
      addresses: [address('', '')],
      groups: ['A', 'A'],
    }));
    assert.equal(stored.displayName, 'Ana Pérez');
    assert.deepEqual(stored.phones, [{ value: '1', kind: 'other', label: null }]);
    assert.deepEqual(stored.addresses, []);
    assert.deepEqual(stored.groups, ['A']);
    assert.equal(calls.length, 0);
  });
});

describe('contra pérdidas de datos', () => {
  const emptyBody: HttpResponse = { status: 200, headers: {}, body: '' };

  async function bookAndSource(handler: (req: HttpRequest) => HttpResponse, authorization = auth) {
    const { http, calls } = makeHttp(handler);
    const source = googleSource(http, authorization);
    const book = (await source.listBooks())[0]!;
    return { source, book, calls };
  }

  async function rejectsKind(promise: Promise<unknown>, kind: string): Promise<void> {
    await assert.rejects(promise, (error) => {
      assertSourceError(error, kind);
      return true;
    });
  }

  it('un 200 vacío o con totalItems y sin contactos es protocol', async () => {
    for (const response of [emptyBody, jsonResponse(200, { totalItems: 3 }), jsonResponse(200, { totalItems: 3, connections: [] })]) {
      const { source, book } = await bookAndSource(() => response);
      await rejectsKind(source.listVersions(book), 'protocol');
    }
    const { source, book } = await bookAndSource(() => jsonResponse(200, { totalItems: 0 }));
    assert.equal((await source.listVersions(book)).size, 0);
  });

  it('remove relee: versión distinta es conflict sin borrar', async () => {
    const { source, book, calls } = await bookAndSource(() => jsonResponse(200, person('people/c1')));
    await rejectsKind(source.remove(book, 'people/c1', 'etag-viejo'), 'conflict');
    assert.deepEqual(calls.map((call) => call.method), ['GET']);
  });

  it('remove borra si la versión coincide y no lanza si ya no existe', async () => {
    const same = await bookAndSource((req) => jsonResponse(200, req.method === 'GET' ? person('people/c1') : {}));
    await same.source.remove(same.book, 'people/c1', 'etag-people/c1');
    assert.deepEqual(same.calls.map((call) => call.method), ['GET', 'DELETE']);
    const gone = await bookAndSource(() => jsonResponse(404, {}));
    await gone.source.remove(gone.book, 'people/c1', 'etag-people/c1');
    assert.deepEqual(gone.calls.map((call) => call.method), ['GET']);
  });

  it('un fallo de authorization es network sin su mensaje; un SourceError pasa tal cual', async () => {
    const broken = await bookAndSource(() => jsonResponse(200, {}), async () => {
      throw new Error('refresh ya29.secreto rechazado');
    });
    await assert.rejects(broken.source.listVersions(broken.book), (error) => {
      assert.equal(assertSourceError(error, 'network').message.includes('ya29'), false);
      return true;
    });
    assert.equal(broken.calls.length, 0);
    const original = new SourceError('auth', 'Vuelve a conectar.');
    const expired = await bookAndSource(() => jsonResponse(200, {}), async () => {
      throw original;
    });
    await assert.rejects(expired.source.listVersions(expired.book), (error) => error === original);
  });

  it('editar solo el nombre visible habiendo nombre y apellido lanza protocol sin escribir', async () => {
    const { source, book, calls } = await bookAndSource(() => jsonResponse(500, {}));
    const raw = person('people/c1', { names: [{ givenName: 'Ana', familyName: 'Pérez', displayName: 'Ana Pérez' }] });
    const current = currentFromPerson(raw, contactFields({ givenName: 'Ana', familyName: 'Pérez', displayName: 'Ana Pérez' }));
    await assert.rejects(source.update(book, current, { ...current.fields, displayName: 'Anita' }), (error) => {
      assert.match(assertSourceError(error, 'protocol').message, /nombre y el apellido/);
      return true;
    });
    assert.equal(calls.length, 0);
  });
});
