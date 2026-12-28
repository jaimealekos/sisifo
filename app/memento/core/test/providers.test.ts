import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DavError,
  type HttpFn,
  type HttpRequest,
  type HttpResponse,
} from '../src/dav/index.ts';
import { calDavProvider, icsProvider, newResourceHref } from '../src/providers.ts';
import type { CalendarConfig } from '../src/model.ts';

const XML = '<?xml version="1.0" encoding="utf-8"?>';

const response = (body: string, status = 200, headers: Record<string, string> = {}): HttpResponse => ({
  status,
  headers,
  body,
});

const statusText = (status: number): string => {
  if (status === 200) return 'OK';
  if (status === 403) return 'Forbidden';
  return 'Error';
};

const responseNode = (href: string, props: string, status = 200): string =>
  `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop>`
  + `<d:status>HTTP/1.1 ${status} ${statusText(status)}</d:status></d:propstat></d:response>`;

const multistatus = (...nodes: string[]): string =>
  `${XML}<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${nodes.join('')}</d:multistatus>`;

interface Fake { http: HttpFn; requests: HttpRequest[] }

function fakeHttp(responses: HttpResponse[]): Fake {
  const requests: HttpRequest[] = [];
  const queue = [...responses];
  const http: HttpFn = async (req) => {
    requests.push(req);
    const next = queue.shift();
    if (next === undefined) throw new Error(`Sin respuesta preparada para ${req.method} ${req.url}`);
    return next;
  };
  return { http, requests };
}

function event(uid: string, summary: string): string[] {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTART:20260101T100000Z',
    'DTEND:20260101T110000Z',
    `SUMMARY:${summary}`,
    'END:VEVENT',
  ];
}

function calendar(...events: string[][]): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Memento//Test//EN',
    'X-WR-CALNAME:Mi agenda',
    'X-APPLE-CALENDAR-COLOR:#ff0000',
    ...events.flat(),
    'END:VCALENDAR',
  ].join('\r\n');
}

function config(overrides: Partial<CalendarConfig> = {}): CalendarConfig {
  return {
    id: 'c1',
    accountId: 'a1',
    kind: 'ics',
    url: 'https://example.com/agenda.ics',
    name: 'Agenda',
    color: '#123456',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 0,
    highlighted: false,
    localOverrides: [],
    ...overrides,
  };
}

describe('newResourceHref', () => {
  it('codifica el uid y añade .ics', () => {
    assert.equal(
      newResourceHref(config({ url: 'https://cal.example/cal/' }), 'abc@memento'),
      'https://cal.example/cal/abc%40memento.ics',
    );
  });
});

describe('calDavProvider', () => {
  it('writable es !readOnly', () => {
    const { http } = fakeHttp([]);
    const authorization = async (): Promise<string> => 'Basic x';
    assert.equal(calDavProvider(http, config({ readOnly: false }), authorization).writable, true);
    assert.equal(calDavProvider(http, config({ readOnly: true }), authorization).writable, false);
  });

  it('delega info en CalDavClient con la URL del calendario', async () => {
    const body = multistatus(responseNode('/agenda/', '<d:displayname>Agenda</d:displayname>'));
    const { http, requests } = fakeHttp([response(body, 207)]);
    const provider = calDavProvider(
      http,
      config({ kind: 'caldav', url: 'https://cal.example/agenda/' }),
      async () => 'Basic x',
    );
    const info = await provider.info();
    assert.equal(info.displayName, 'Agenda');
    assert.equal(requests[0]?.method, 'PROPFIND');
    assert.equal(requests[0]?.url, 'https://cal.example/agenda/');
    assert.equal(requests[0]?.headers['authorization'], 'Basic x');
  });

  it('delega put en CalDavClient', async () => {
    const { http, requests } = fakeHttp([response('', 204, { etag: '"nuevo"' })]);
    const provider = calDavProvider(
      http,
      config({ kind: 'caldav', url: 'https://cal.example/agenda/' }),
      async () => 'Bearer t',
    );
    const etag = await provider.put('https://cal.example/agenda/a.ics', 'ics', 'e1');
    assert.equal(etag, 'nuevo');
    assert.equal(requests[0]?.method, 'PUT');
    assert.equal(requests[0]?.headers['if-match'], '"e1"');
    assert.equal(requests[0]?.headers['authorization'], 'Bearer t');
  });
});

describe('calDavProvider: escrituras fuera de su servidor', () => {
  for (const href of ['https://otro.example/1.ics', 'http://cal.example/h/a/1.ics', 'https://cal.example:8443/h/a/1.ics']) {
    it(`no envía PUT ni DELETE a ${href}`, async () => {
      const { http, requests } = fakeHttp([]);
      const provider = calDavProvider(http, config({ kind: 'caldav', url: 'https://cal.example/h/a/' }), async () => 'Basic x');
      const rejected = (error: unknown): boolean => error instanceof DavError && error.kind === 'protocol';
      await assert.rejects(provider.put(href, 'ics', 'e1'), rejected);
      await assert.rejects(provider.remove(href, 'e1'), rejected);
      assert.equal(requests.length, 0);
    });
  }
});

describe('icsProvider.info', () => {
  it('lee displayName, color, ctag del ETag y marca readOnly', async () => {
    const body = calendar(event('a@test', 'A'));
    const { http } = fakeHttp([response(body, 200, { etag: 'v1' })]);
    const info = await icsProvider(http, config()).info();
    assert.deepEqual(info, { displayName: 'Mi agenda', color: '#ff0000', ctag: 'v1', readOnly: true, isCalendar: true });
  });

  it('usa Last-Modified si no hay ETag', async () => {
    const when = 'Wed, 01 Jan 2026 00:00:00 GMT';
    const { http } = fakeHttp([response(calendar(event('a@test', 'A')), 200, { 'last-modified': when })]);
    const info = await icsProvider(http, config()).info();
    assert.equal(info.ctag, when);
  });

  it('usa un hash de 16 caracteres si faltan cabeceras y es estable entre rondas', async () => {
    const body = calendar(event('a@test', 'A'));
    const first = await icsProvider(fakeHttp([response(body)]).http, config()).info();
    const second = await icsProvider(fakeHttp([response(body)]).http, config()).info();
    assert.match(first.ctag ?? '', /^[0-9a-f]{16}$/);
    assert.equal(first.ctag, second.ctag);
  });

  it('deshace los escapes de X-WR-CALNAME', async () => {
    const body = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'X-WR-CALNAME:Agenda\\, mía\\; diaria\\n(v2)',
      'END:VCALENDAR',
    ].join('\r\n');
    const { http } = fakeHttp([response(body)]);
    const info = await icsProvider(http, config()).info();
    assert.equal(info.displayName, 'Agenda, mía; diaria\n(v2)');
  });
});

describe('icsProvider.listEtags', () => {
  it('devuelve una entrada por UID con href anclado al uid codificado', async () => {
    const body = calendar(event('a@test', 'A'), event('b@test', 'B'), event('c@test', 'C'));
    const { http, requests } = fakeHttp([response(body)]);
    const etags = await icsProvider(http, config()).listEtags();
    assert.equal(etags.size, 3);
    assert.ok(etags.has('https://example.com/agenda.ics#a%40test'));
    assert.ok(etags.has('https://example.com/agenda.ics#b%40test'));
    assert.ok(etags.has('https://example.com/agenda.ics#c%40test'));
    assert.equal(requests.length, 1);
  });

  it('mantiene el etag de los eventos no modificados y cambia solo el tocado', async () => {
    const before = calendar(event('a@test', 'A'), event('b@test', 'B'));
    const after = calendar(event('a@test', 'A'), event('b@test', 'B cambiado'));
    const oldEtags = await icsProvider(fakeHttp([response(before)]).http, config()).listEtags();
    const newEtags = await icsProvider(fakeHttp([response(after)]).http, config()).listEtags();
    assert.equal(oldEtags.get('https://example.com/agenda.ics#a%40test'),
      newEtags.get('https://example.com/agenda.ics#a%40test'));
    assert.notEqual(oldEtags.get('https://example.com/agenda.ics#b%40test'),
      newEtags.get('https://example.com/agenda.ics#b%40test'));
  });
});

describe('icsProvider.fetch', () => {
  it('descarga una sola vez y devuelve solo los hrefs pedidos con su etag', async () => {
    const body = calendar(event('a@test', 'A'), event('b@test', 'B'), event('c@test', 'C'));
    const { http, requests } = fakeHttp([response(body)]);
    const provider = icsProvider(http, config());
    const etags = await provider.listEtags();
    const hrefs = [...etags.keys()].slice(0, 2);
    const resources = await provider.fetch(hrefs);
    assert.deepEqual(resources.map((resource) => resource.href), hrefs);
    for (const resource of resources) {
      assert.equal(resource.etag, etags.get(resource.href));
      assert.match(resource.ics, /^BEGIN:VCALENDAR/);
    }
    assert.equal(requests.length, 1);
  });

  it('pide webcal:// como https://', async () => {
    const { http, requests } = fakeHttp([response(calendar(event('a@test', 'A')))]);
    await icsProvider(http, config({ url: 'webcal://example.com/agenda.ics' })).info();
    assert.equal(requests[0]?.url, 'https://example.com/agenda.ics');
  });
});

describe('icsProvider errores', () => {
  it('writable es false', () => {
    const { http } = fakeHttp([]);
    assert.equal(icsProvider(http, config()).writable, false);
  });

  it('put, remove y setProperties lanzan forbidden', async () => {
    const provider = icsProvider(fakeHttp([]).http, config());
    const forbidden = (err: unknown): boolean =>
      err instanceof DavError
      && err.kind === 'forbidden'
      && err.message === 'Las suscripciones .ics son de solo lectura.';
    await assert.rejects(provider.put('h', 'ics', null), forbidden);
    await assert.rejects(provider.remove('h', null), forbidden);
    await assert.rejects(provider.setProperties({ displayName: 'X' }), forbidden);
  });

  it('un cuerpo que no es iCalendar lanza protocol', async () => {
    const { http } = fakeHttp([response('<html>no</html>')]);
    await assert.rejects(
      icsProvider(http, config()).info(),
      (err: unknown) => err instanceof DavError
        && err.kind === 'protocol'
        && err.message === 'La URL no devuelve un calendario .ics.',
    );
  });

  it('clasifica un 401 como auth antes de mirar el cuerpo', async () => {
    const { http } = fakeHttp([response('<html>no</html>', 401)]);
    await assert.rejects(
      icsProvider(http, config()).info(),
      (err: unknown) => err instanceof DavError && err.kind === 'auth' && err.status === 401,
    );
  });

  it('un .ics mal formado lanza protocol y conserva la causa', async () => {
    const broken = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a@test';
    await assert.rejects(
      icsProvider(fakeHttp([response(broken)]).http, config()).listEtags(),
      (err: unknown) => err instanceof DavError
        && err.kind === 'protocol'
        && err.cause instanceof Error,
    );
  });
});
