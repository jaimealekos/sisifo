import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CalDavClient,
  DavError,
  basicAuth,
  type HttpFn,
  type HttpRequest,
  type HttpResponse,
} from '../../src/dav/index.ts';

const ID = '0000000000000000000000000000000a';
const ZOHO = `https://calendar.zoho.eu/caldav/${ID}/events/`;
const XML = '<?xml version="1.0" encoding="utf-8"?>';

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/dav/${name}`, import.meta.url), 'utf8');

const response = (body: string, status = 207, headers: Record<string, string> = {}): HttpResponse => ({
  status,
  headers: { 'content-type': 'application/xml; charset=utf-8', ...headers },
  body,
});

const statusText = (status: number): string => {
  if (status === 200) return 'OK';
  if (status === 403) return 'Forbidden';
  if (status === 404) return 'Not Found';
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

const client = (http: HttpFn, authorization: () => Promise<string> = async () => 'Basic test'): CalDavClient =>
  new CalDavClient(http, authorization);

const countHrefs = (body: string): number => (body.match(/<d:href>/g) ?? []).length;

describe('basicAuth', () => {
  it('codifica usuario y contraseña en UTF-8', () => {
    assert.equal(basicAuth('a@b.c', 'ñ'), 'Basic YUBiLmM6w7E=');
  });
});

describe('CalDavClient.info', () => {
  it('lee nombre, color, ctag y permisos de la respuesta real de Zoho', async () => {
    const { http, requests } = fakeHttp([response(fixture('zoho-propfind.xml'))]);
    const info = await client(http).info(ZOHO);
    assert.deepEqual(info, {
      displayName: 'Calendario A',
      color: '#edaeb6',
      ctag: '1700000000001',
      readOnly: false,
      isCalendar: true,
    });
    assert.equal(requests[0]?.method, 'PROPFIND');
    assert.equal(requests[0]?.url, ZOHO);
    assert.equal(requests[0]?.headers.depth, '0');
    assert.match(requests[0]?.body ?? '', /calendar-color/);
  });

  it('marca readOnly cuando solo hay privilegio read', async () => {
    const { http } = fakeHttp([response(fixture('zoho-propfind-readonly.xml'))]);
    const info = await client(http).info(ZOHO);
    assert.deepEqual(info, {
      displayName: 'Calendario B',
      color: '#eb0000',
      ctag: '1700000000002',
      readOnly: true,
      isCalendar: true,
    });
  });

  it('normaliza #RRGGBBAA y mayúsculas y asume readOnly false sin privilegios', async () => {
    const body = multistatus(responseNode(
      '/x/',
      '<d:displayname>X</d:displayname><d:calendar-color>#AABBCC80</d:calendar-color><d:getctag>5</d:getctag>',
    ));
    const { http } = fakeHttp([response(body)]);
    const info = await client(http).info(ZOHO);
    assert.deepEqual(info, { displayName: 'X', color: '#aabbcc', ctag: '5', readOnly: false, isCalendar: true });
  });

  it('usa sync-token como ctag si no hay getctag', async () => {
    const body = multistatus(responseNode('/x/', '<d:displayname>X</d:displayname><d:sync-token>42</d:sync-token>'));
    const { http } = fakeHttp([response(body)]);
    const info = await client(http).info(ZOHO);
    assert.equal(info.ctag, '42');
  });

  it('marca isCalendar false si resourcetype existe sin calendar y true si falta, y pide resourcetype', async () => {
    const root = multistatus(responseNode(
      '/',
      '<d:resourcetype><d:collection/></d:resourcetype><d:displayname>Raíz</d:displayname>',
    ));
    const rootInfo = await client(fakeHttp([response(root)]).http).info('https://caldav.icloud.com/');
    assert.equal(rootInfo.isCalendar, false);

    const missing = multistatus(responseNode('/x/', '<d:displayname>X</d:displayname>'));
    const { http, requests } = fakeHttp([response(missing)]);
    const info = await client(http).info(ZOHO);
    assert.equal(info.isCalendar, true);
    assert.match(requests[0]?.body ?? '', /resourcetype/);

    const empty = multistatus(responseNode('/x/', '<d:resourcetype/><d:displayname>X</d:displayname>'));
    const emptyInfo = await client(fakeHttp([response(empty)]).http).info(ZOHO);
    assert.equal(emptyInfo.isCalendar, true);
  });
});

describe('CalDavClient.ownerAddresses', () => {
  it('resuelve el owner y devuelve las direcciones mailto en minúsculas y sin duplicados', async () => {
    const owner = multistatus(responseNode(
      `/caldav/${ID}/events/`,
      '<d:owner><d:href>/principals/ana/</d:href></d:owner>',
    ));
    const addresses = multistatus(responseNode(
      '/principals/ana/',
      '<c:calendar-user-address-set><d:href>mailto:Ana@Example.COM</d:href>'
      + '<d:href>mailto:ana@example.com</d:href><d:href>mailto:otro@x.es</d:href>'
      + '</c:calendar-user-address-set>',
    ));
    const { http, requests } = fakeHttp([response(owner), response(addresses)]);
    const result = await client(http).ownerAddresses(ZOHO);
    assert.deepEqual(result, ['ana@example.com', 'otro@x.es']);
    assert.equal(requests.length, 2);
    assert.equal(requests[0]?.method, 'PROPFIND');
    assert.equal(requests[0]?.url, ZOHO);
    assert.equal(requests[0]?.headers.depth, '0');
    assert.match(requests[0]?.body ?? '', /owner/);
    assert.equal(requests[1]?.url, 'https://calendar.zoho.eu/principals/ana/');
    assert.match(requests[1]?.body ?? '', /calendar-user-address-set/);
  });

  it('devuelve [] si la colección no declara owner', async () => {
    const body = multistatus(responseNode(`/caldav/${ID}/events/`, '<d:displayname>X</d:displayname>'));
    const { http, requests } = fakeHttp([response(body)]);
    assert.deepEqual(await client(http).ownerAddresses(ZOHO), []);
    assert.equal(requests.length, 1);
  });

  it('devuelve [] si el owner o el conjunto de direcciones responden 404', async () => {
    const noOwner = fakeHttp([response('', 404)]);
    assert.deepEqual(await client(noOwner.http).ownerAddresses(ZOHO), []);

    const owner = multistatus(responseNode('/caldav/x/', '<d:owner><d:href>/principals/ana/</d:href></d:owner>'));
    const noSet = fakeHttp([response(owner), response('', 404)]);
    assert.deepEqual(await client(noSet.http).ownerAddresses(ZOHO), []);
  });

  it('devuelve [] si el owner está en otro host y no envía Authorization allí', async () => {
    const owner = multistatus(responseNode(
      `/caldav/${ID}/events/`,
      '<d:owner><d:href>https://otro.example/principals/ana/</d:href></d:owner>',
    ));
    const { http, requests } = fakeHttp([response(owner)]);
    assert.deepEqual(await client(http).ownerAddresses(ZOHO), []);
    assert.deepEqual(requests.map((request) => request.url), [ZOHO]);
  });
});

describe('CalDavClient.listEtags', () => {
  it('excluye la colección y resuelve los hrefs a URL absoluta', async () => {
    const body = multistatus(
      responseNode(`/caldav/${ID}/events/`, '<d:getetag>"ctag"</d:getetag>'),
      responseNode(`/caldav/${ID}/events/aaa%40zoho.eu.ics`, '<d:getetag>"e1"</d:getetag>'),
      responseNode(`/caldav/${ID}/events/bbb%40zoho.eu.ics`, '<d:getetag>e2</d:getetag>'),
    );
    const { http, requests } = fakeHttp([response(body)]);
    const etags = await client(http).listEtags(ZOHO);
    assert.equal(etags.size, 2);
    assert.equal(etags.get(`https://calendar.zoho.eu/caldav/${ID}/events/aaa%40zoho.eu.ics`), 'e1');
    assert.equal(etags.get(`https://calendar.zoho.eu/caldav/${ID}/events/bbb%40zoho.eu.ics`), 'e2');
    assert.equal(requests[0]?.method, 'REPORT');
    assert.equal(requests[0]?.headers.depth, '1');
  });

  it('excluye la colección ignorando la barra final', async () => {
    const body = multistatus(
      responseNode(`/caldav/${ID}/events`, '<d:getetag>"ctag"</d:getetag>'),
      responseNode(`/caldav/${ID}/events/a.ics`, '<d:getetag>"e"</d:getetag>'),
    );
    const { http } = fakeHttp([response(body)]);
    const etags = await client(http).listEtags(ZOHO);
    assert.equal(etags.size, 1);
    assert.equal(etags.get(`${ZOHO}a.ics`), 'e');
  });

  it('quita el prefijo débil W/ de los etags', async () => {
    const body = multistatus(responseNode(`/caldav/${ID}/events/a.ics`, '<d:getetag>W/"w2"</d:getetag>'));
    const { http } = fakeHttp([response(body)]);
    const etags = await client(http).listEtags(ZOHO);
    assert.equal(etags.get(`${ZOHO}a.ics`), 'w2');
  });

  it('filtra siempre por VEVENT en el cuerpo del REPORT', async () => {
    const { http, requests } = fakeHttp([response(multistatus())]);
    await client(http).listEtags(ZOHO);
    const sent = requests[0]?.body ?? '';
    assert.match(sent, /<c:comp-filter name="VEVENT"\/>/);
    assert.doesNotMatch(sent, /VTODO/);
  });

  it('lanza protocol si la URL de la colección no es válida', async () => {
    const body = multistatus(responseNode('/x/', '<d:getetag>"e"</d:getetag>'));
    const { http } = fakeHttp([response(body)]);
    await assert.rejects(
      client(http).listEtags('no-es-una-url'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol',
    );
  });
});

describe('CalDavClient.multiget', () => {
  it('parte en lotes de 50, normaliza el CRLF y omite los 404', async () => {
    const hrefs = Array.from({ length: 120 }, (_, i) => `${ZOHO}e${i}.ics`);
    const first = multistatus(
      responseNode(
        `/caldav/${ID}/events/e0.ics`,
        '<d:getetag>"e0"</d:getetag><c:calendar-data>BEGIN:VCALENDAR&#13;\nSUMMARY:Hola&#13;\nEND:VCALENDAR</c:calendar-data>',
      ),
      responseNode(`/caldav/${ID}/events/e1.ics`, '', 404),
    );
    const third = multistatus(responseNode(
      `/caldav/${ID}/events/e119.ics`,
      '<d:getetag>"e119"</d:getetag><c:calendar-data>BEGIN:VEVENT&#13;\nEND:VEVENT</c:calendar-data>',
    ));
    const { http, requests } = fakeHttp([response(first), response(multistatus()), response(third)]);
    const items = await client(http).multiget(ZOHO, hrefs);
    assert.equal(requests.length, 3);
    assert.deepEqual(requests.map((r) => countHrefs(r.body ?? '')), [50, 50, 20]);
    assert.equal(items.length, 2);
    assert.deepEqual(items[0], {
      href: `${ZOHO}e0.ics`,
      etag: 'e0',
      ics: 'BEGIN:VCALENDAR\r\nSUMMARY:Hola\r\nEND:VCALENDAR',
    });
    assert.equal(items[1]?.etag, 'e119');
  });

  it('envía en el cuerpo solo el pathname codificado, no la URL absoluta', async () => {
    const href = `${ZOHO}aaa%40zoho.eu.ics`;
    const body = multistatus(responseNode(
      `/caldav/${ID}/events/aaa%40zoho.eu.ics`,
      '<d:getetag>"e"</d:getetag><c:calendar-data>X</c:calendar-data>',
    ));
    const { http, requests } = fakeHttp([response(body)]);
    await client(http).multiget(ZOHO, [href]);
    const sent = requests[0]?.body ?? '';
    assert.match(sent, new RegExp(`<d:href>/caldav/${ID}/events/aaa%40zoho.eu.ics</d:href>`));
    assert.doesNotMatch(sent, /https:\/\//);
    assert.equal(countHrefs(sent), 1);
  });

  it('normaliza cualquier salto de línea a CRLF, también dentro de CDATA', async () => {
    const body = multistatus(
      responseNode(
        `/caldav/${ID}/events/lf.ics`,
        '<d:getetag>"a"</d:getetag><c:calendar-data>BEGIN:VCALENDAR\nEND:VCALENDAR</c:calendar-data>',
      ),
      responseNode(
        `/caldav/${ID}/events/crlf.ics`,
        '<d:getetag>"b"</d:getetag><c:calendar-data>BEGIN:VCALENDAR\r\nEND:VCALENDAR</c:calendar-data>',
      ),
      responseNode(
        `/caldav/${ID}/events/cdata.ics`,
        '<d:getetag>"c"</d:getetag><c:calendar-data><![CDATA[BEGIN:VCALENDAR\nEND:VCALENDAR]]></c:calendar-data>',
      ),
    );
    const { http } = fakeHttp([response(body)]);
    const items = await client(http).multiget(ZOHO, [
      `${ZOHO}lf.ics`, `${ZOHO}crlf.ics`, `${ZOHO}cdata.ics`,
    ]);
    for (const item of items) assert.equal(item.ics, 'BEGIN:VCALENDAR\r\nEND:VCALENDAR');
  });

  it('decodifica las entidades XML del calendar-data', async () => {
    const body = multistatus(responseNode(
      `/caldav/${ID}/events/ent.ics`,
      '<d:getetag>"e"</d:getetag><c:calendar-data>SUMMARY:A &amp; B &lt;x&gt; caf&#233;</c:calendar-data>',
    ));
    const { http } = fakeHttp([response(body)]);
    const items = await client(http).multiget(ZOHO, [`${ZOHO}ent.ics`]);
    assert.equal(items[0]?.ics, 'SUMMARY:A & B <x> café');
  });

  it('omite el 404 declarado con <status> a nivel de <response>', async () => {
    const gone = '<d:response><d:href>/x/gone.ics</d:href>'
      + '<d:status>HTTP/1.1 404 Not Found</d:status></d:response>';
    const body = multistatus(
      gone,
      responseNode(`/caldav/${ID}/events/ok.ics`, '<d:getetag>"e"</d:getetag><c:calendar-data>X</c:calendar-data>'),
    );
    const { http } = fakeHttp([response(body)]);
    const items = await client(http).multiget(ZOHO, [`${ZOHO}gone.ics`, `${ZOHO}ok.ics`]);
    assert.deepEqual(items.map((item) => item.href), [`${ZOHO}ok.ics`]);
  });

  it('lanza protocol si una respuesta 200 no trae getetag o calendar-data', async () => {
    const noEtag = multistatus(responseNode(`/caldav/${ID}/events/a.ics`, '<c:calendar-data>X</c:calendar-data>'));
    await assert.rejects(
      client(fakeHttp([response(noEtag)]).http).multiget(ZOHO, [`${ZOHO}a.ics`]),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol',
    );
    const noData = multistatus(responseNode(`/caldav/${ID}/events/a.ics`, '<d:getetag>"e"</d:getetag>'));
    await assert.rejects(
      client(fakeHttp([response(noData)]).http).multiget(ZOHO, [`${ZOHO}a.ics`]),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol',
    );
  });

  it('lee la respuesta de Google (etags entre comillas y prefijos distintos)', async () => {
    const { http } = fakeHttp([response(fixture('google-multiget.xml'))]);
    const items = await client(http).multiget(ZOHO, [`${ZOHO}g.ics`]);
    assert.deepEqual(items, [{
      href: `https://calendar.zoho.eu/caldav/${ID}/events/g.ics`,
      etag: 'google-etag',
      ics: 'BEGIN:VEVENT\r\nEND:VEVENT',
    }]);
  });
});

describe('CalDavClient.put', () => {
  it('envía If-None-Match * al crear y devuelve el etag nuevo sin comillas', async () => {
    const { http, requests } = fakeHttp([response('', 201, { etag: '"nuevo"' })]);
    const etag = await client(http).put(`${ZOHO}nuevo.ics`, 'BEGIN:VCALENDAR\r\n', null);
    assert.equal(etag, 'nuevo');
    assert.equal(requests[0]?.method, 'PUT');
    assert.equal(requests[0]?.headers['if-none-match'], '*');
    assert.equal(requests[0]?.headers['if-match'], undefined);
    assert.equal(requests[0]?.headers['content-type'], 'text/calendar; charset=utf-8');
  });

  it('envía If-Match entre comillas al actualizar', async () => {
    const { http, requests } = fakeHttp([response('', 204, { etag: 'e2' })]);
    const etag = await client(http).put(`${ZOHO}a.ics`, 'ics', 'e1');
    assert.equal(requests[0]?.headers['if-match'], '"e1"');
    assert.equal(etag, 'e2');
  });

  it('con force no condiciona la escritura y devuelve null si no hay ETag', async () => {
    const { http, requests } = fakeHttp([response('', 204)]);
    const etag = await client(http).put(`${ZOHO}a.ics`, 'ics', 'e1', { force: true });
    assert.equal(etag, null);
    assert.equal(requests[0]?.headers['if-match'], undefined);
    assert.equal(requests[0]?.headers['if-none-match'], undefined);
  });

  it('un 412 lanza DavError de conflicto', async () => {
    const { http } = fakeHttp([response('conflicto', 412)]);
    await assert.rejects(
      client(http).put(`${ZOHO}a.ics`, 'ics', 'e1'),
      (err: unknown) => err instanceof DavError
        && err.kind === 'conflict'
        && err.status === 412
        && err.message === 'El evento cambió en el servidor.',
    );
  });

  it('quita el prefijo débil W/ del ETag devuelto', async () => {
    const { http } = fakeHttp([response('', 204, { etag: 'W/"weak"' })]);
    assert.equal(await client(http).put(`${ZOHO}a.ics`, 'ics', null), 'weak');
  });

  it('con etag vacío escribe sin condición (ni If-Match ni If-None-Match)', async () => {
    const { http, requests } = fakeHttp([response('', 204, { etag: 'e2' })]);
    const etag = await client(http).put(`${ZOHO}a.ics`, 'ics', '');
    assert.equal(requests[0]?.headers['if-match'], undefined);
    assert.equal(requests[0]?.headers['if-none-match'], undefined);
    assert.equal(etag, 'e2');
  });
});

describe('CalDavClient.remove', () => {
  it('con etag envía If-Match y acepta 204', async () => {
    const { http, requests } = fakeHttp([response('', 204)]);
    await client(http).remove(`${ZOHO}a.ics`, 'e1');
    assert.equal(requests[0]?.method, 'DELETE');
    assert.equal(requests[0]?.headers['if-match'], '"e1"');
  });

  it('trata un 404 como éxito', async () => {
    const { http, requests } = fakeHttp([response('', 404)]);
    await client(http).remove(`${ZOHO}a.ics`, null);
    assert.equal(requests[0]?.headers['if-match'], undefined);
  });

  it('con etag vacío borra sin condición', async () => {
    const { http, requests } = fakeHttp([response('', 204)]);
    await client(http).remove(`${ZOHO}a.ics`, '');
    assert.equal(requests[0]?.headers['if-match'], undefined);
  });
});

describe('CalDavClient autorización', () => {
  it('llama a authorization en cada petición y coloca su valor en la cabecera', async () => {
    let calls = 0;
    const authorization = async (): Promise<string> => {
      calls += 1;
      return `Bearer ${calls}`;
    };
    const { http, requests } = fakeHttp([response(multistatus()), response(multistatus())]);
    const dav = client(http, authorization);
    await dav.listEtags(ZOHO);
    await dav.listEtags(ZOHO);
    assert.equal(calls, 2);
    assert.equal(requests[0]?.headers.authorization, 'Bearer 1');
    assert.equal(requests[1]?.headers.authorization, 'Bearer 2');
  });
});

describe('CalDavClient errores', () => {
  it('clasifica 401, 403 y 500 con su mensaje', async () => {
    const cases: Array<[number, DavError['kind'], string | null]> = [
      [401, 'auth', `El servidor rechazó el usuario o la contraseña (${ZOHO}). Revísalos en Ajustes.`],
      [403, 'forbidden', `Sin permiso de escritura en ${ZOHO}.`],
      [500, 'server', null],
    ];
    for (const [status, kind, message] of cases) {
      const { http } = fakeHttp([response('', status)]);
      await assert.rejects(client(http).info(ZOHO), (err: unknown) => {
        assert.ok(err instanceof DavError);
        assert.equal(err.kind, kind);
        assert.equal(err.status, status);
        assert.equal(err.url, ZOHO);
        if (message !== null) assert.equal(err.message, message);
        return true;
      });
    }
  });

  it('convierte un fallo de red en DavError network con el host', async () => {
    const http: HttpFn = async () => {
      throw new TypeError('fetch failed');
    };
    await assert.rejects(
      client(http).info(ZOHO),
      (err: unknown) => err instanceof DavError
        && err.kind === 'network'
        && err.status === null
        && err.message === 'Sin conexión con calendar.zoho.eu.',
    );
  });

  it('clasifica un XML ilegible como protocol', async () => {
    const { http } = fakeHttp([response('esto no es XML <<<')]);
    await assert.rejects(client(http).info(ZOHO), (err: unknown) => err instanceof DavError && err.kind === 'protocol');
  });

  it('clasifica un 207 sin respuestas como protocol', async () => {
    const { http } = fakeHttp([response(multistatus())]);
    await assert.rejects(client(http).info(ZOHO), (err: unknown) => err instanceof DavError && err.kind === 'protocol');
  });
});

describe('CalDavClient.setProperties', () => {
  it('devuelve true cuando la propstat responde 200 y envía color con alfa', async () => {
    const { http, requests } = fakeHttp([response(multistatus(responseNode('/x/', '<d:displayname/>')))]);
    const ok = await client(http).setProperties(ZOHO, { displayName: 'Nuevo', color: '#aabbcc' });
    assert.equal(ok, true);
    assert.equal(requests[0]?.method, 'PROPPATCH');
    assert.match(requests[0]?.body ?? '', /<d:displayname>Nuevo<\/d:displayname>/);
    assert.match(requests[0]?.body ?? '', /#AABBCCFF/);
  });

  it('devuelve false cuando la propstat responde 403', async () => {
    const { http } = fakeHttp([response(multistatus(responseNode('/x/', '<d:displayname/>', 403)))]);
    assert.equal(await client(http).setProperties(ZOHO, { displayName: 'X' }), false);
  });

  it('devuelve false cuando el PROPPATCH responde 403', async () => {
    const { http } = fakeHttp([response('', 403)]);
    assert.equal(await client(http).setProperties(ZOHO, { color: '#112233' }), false);
  });
});

describe('CalDavClient.discover', () => {
  it('recorre principal → home → calendarios y descarta los que no admiten VEVENT', async () => {
    const principal = multistatus(responseNode(
      '/principals/user/',
      '<d:current-user-principal><d:href>/principals/user/</d:href></d:current-user-principal>',
    ));
    const home = multistatus(responseNode(
      '/principals/user/',
      '<c:calendar-home-set><d:href>/caldav/user/</d:href></c:calendar-home-set>',
    ));
    const collections = multistatus(
      responseNode(
        '/caldav/user/cal-a/',
        '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Agenda</d:displayname>'
        + '<d:calendar-color>#00FF00</d:calendar-color><c:getctag>7</c:getctag>'
        + '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
      ),
      responseNode(
        '/caldav/user/cal-b/',
        '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Tareas</d:displayname>'
        + '<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>',
      ),
      responseNode('/caldav/user/', '<d:resourcetype><d:collection/></d:resourcetype>'),
    );
    const { http, requests } = fakeHttp([response(principal), response(home), response(collections)]);
    const calendars = await client(http).discover('https://calendar.zoho.eu');
    assert.deepEqual(calendars, [{
      url: 'https://calendar.zoho.eu/caldav/user/cal-a/',
      displayName: 'Agenda',
      color: '#00ff00',
      ctag: '7',
      readOnly: false,
      isCalendar: true,
    }]);
    assert.deepEqual(requests.map((r) => r.url), [
      'https://calendar.zoho.eu',
      'https://calendar.zoho.eu/principals/user/',
      'https://calendar.zoho.eu/caldav/user/',
    ]);
    assert.equal(requests[2]?.headers.depth, '1');
  });

  it('devuelve [] si el servidor responde vacío', async () => {
    const { http } = fakeHttp([response(multistatus()), response(multistatus())]);
    assert.deepEqual(await client(http).discover('https://cal.example'), []);
  });

  it('reintenta en /.well-known/caldav si serverUrl no da principal', async () => {
    const { http, requests } = fakeHttp([
      response(multistatus()),
      response(multistatus(responseNode(
        '/principals/u/',
        '<d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal>',
      ))),
      response(multistatus(responseNode(
        '/principals/u/',
        '<c:calendar-home-set><d:href>/caldav/u/</d:href></c:calendar-home-set>',
      ))),
      response(multistatus(responseNode(
        '/caldav/u/a/',
        '<d:resourcetype><c:calendar/></d:resourcetype>'
        + '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
      ))),
    ]);
    const calendars = await client(http).discover('https://cal.example');
    assert.equal(requests[1]?.url, 'https://cal.example/.well-known/caldav');
    assert.equal(calendars.length, 1);
    assert.equal(calendars[0]?.url, 'https://cal.example/caldav/u/a/');
  });

  it('admite un calendario sin supported-calendar-component-set', async () => {
    const { http } = fakeHttp([
      response(multistatus(responseNode(
        '/principals/u/',
        '<d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal>',
      ))),
      response(multistatus(responseNode(
        '/principals/u/',
        '<c:calendar-home-set><d:href>/caldav/u/</d:href></c:calendar-home-set>',
      ))),
      response(multistatus(responseNode(
        '/caldav/u/a/',
        '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>A</d:displayname>',
      ))),
    ]);
    const calendars = await client(http).discover('https://cal.example');
    assert.equal(calendars.length, 1);
    assert.equal(calendars[0]?.url, 'https://cal.example/caldav/u/a/');
  });

  it('devuelve [] ante un estado inesperado distinto de 401 y 5xx', async () => {
    const { http } = fakeHttp([response('', 403), response('', 403)]);
    assert.deepEqual(await client(http).discover('https://cal.example'), []);
  });

  it('propaga un 5xx como DavError server', async () => {
    const { http } = fakeHttp([response('', 503)]);
    await assert.rejects(
      client(http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'server',
    );
  });

  it('sigue una redirección PROPFIND a un subdominio de icloud y conserva Authorization', async () => {
    const principal = multistatus(responseNode(
      '/123/principal/',
      '<d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal>',
    ));
    const home = multistatus(responseNode(
      '/123/principal/',
      '<c:calendar-home-set><d:href>https://p42-caldav.icloud.com/123/calendars/</d:href></c:calendar-home-set>',
    ));
    const collections = multistatus(
      responseNode(
        '/123/calendars/uno/',
        '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Uno</d:displayname>',
      ),
      responseNode(
        '/123/calendars/dos/',
        '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Dos</d:displayname>',
      ),
    );
    const { http, requests } = fakeHttp([
      response('', 301, { location: 'https://caldav.icloud.com/.well-known/caldav' }),
      response(principal),
      response(home),
      response(collections),
    ]);
    const calendars = await client(http).discover('https://caldav.icloud.com/');
    assert.equal(calendars.length, 2);
    assert.deepEqual(requests.map((request) => request.url), [
      'https://caldav.icloud.com/',
      'https://caldav.icloud.com/.well-known/caldav',
      'https://caldav.icloud.com/123/principal/',
      'https://p42-caldav.icloud.com/123/calendars/',
    ]);
    assert.ok(requests.every((request) => request.method === 'PROPFIND'));
    assert.ok(requests.every((request) => request.headers.authorization === 'Basic test'));
  });

  it('no envía Authorization ni sigue una redirección a otro host', async () => {
    const { http, requests } = fakeHttp([
      response('', 301, { location: 'https://otro.example/.well-known/caldav' }),
    ]);
    await assert.rejects(
      client(http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /otro servidor/.test(err.message),
    );
    assert.deepEqual(requests.map((request) => request.url), ['https://cal.example']);
    assert.equal(requests.some((request) => request.url.includes('otro.example')), false);
  });

  it('rechaza redirecciones sin https o con más de 3 saltos', async () => {
    const insecure = fakeHttp([response('', 302, { location: 'http://cal.example/caldav' })]);
    await assert.rejects(
      client(insecure.http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /https/.test(err.message),
    );

    const hops = [
      response('', 301, { location: 'https://cal.example/a' }),
      response('', 301, { location: 'https://cal.example/b' }),
      response('', 301, { location: 'https://cal.example/c' }),
      response('', 301, { location: 'https://cal.example/d' }),
    ];
    const loop = fakeHttp(hops);
    await assert.rejects(
      client(loop.http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /redirecciones/.test(err.message),
    );
    assert.equal(loop.requests.length, 4);
  });

  it('sigue una redirección 307 en un PUT del mismo host conservando método y cuerpo', async () => {
    const { http, requests } = fakeHttp([
      response('', 307, { location: 'https://cal.example/otra/a.ics' }),
      response('', 204, { etag: '"e2"' }),
    ]);
    const etag = await client(http).put('https://cal.example/a.ics', 'BEGIN:VCALENDAR', null);
    assert.equal(etag, 'e2');
    assert.equal(requests.length, 2);
    assert.equal(requests[1]?.url, 'https://cal.example/otra/a.ics');
    assert.ok(requests.every((request) => request.method === 'PUT'));
    assert.ok(requests.every((request) => request.body === 'BEGIN:VCALENDAR'));
    assert.ok(requests.every((request) => request.headers.authorization === 'Basic test'));
  });

  it('rechaza un current-user-principal o calendar-home-set en otro host', async () => {
    const evilPrincipal = multistatus(responseNode(
      '/',
      '<d:current-user-principal><d:href>https://otro.example/principal/</d:href></d:current-user-principal>',
    ));
    const first = fakeHttp([response(evilPrincipal)]);
    await assert.rejects(
      client(first.http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /otro servidor/.test(err.message),
    );
    assert.deepEqual(first.requests.map((request) => request.url), ['https://cal.example']);

    const principal = multistatus(responseNode(
      '/principals/u/',
      '<d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal>',
    ));
    const evilHome = multistatus(responseNode(
      '/principals/u/',
      '<c:calendar-home-set><d:href>https://otro.example/home/</d:href></c:calendar-home-set>',
    ));
    const second = fakeHttp([response(principal), response(evilHome)]);
    await assert.rejects(
      client(second.http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /otro servidor/.test(err.message),
    );
    assert.equal(second.requests.some((request) => request.url.includes('otro.example')), false);
  });

  it('rechaza un principal http:// desde un servidor https://', async () => {
    const principal = multistatus(responseNode(
      '/',
      '<d:current-user-principal><d:href>http://cal.example/principals/u/</d:href></d:current-user-principal>',
    ));
    const { http, requests } = fakeHttp([response(principal)]);
    await assert.rejects(
      client(http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /https a http/.test(err.message),
    );
    assert.deepEqual(requests.map((request) => request.url), ['https://cal.example']);
  });

  it('rechaza un calendario listado en otro host antes de usarlo', async () => {
    const principal = multistatus(responseNode(
      '/principals/u/',
      '<d:current-user-principal><d:href>/principals/u/</d:href></d:current-user-principal>',
    ));
    const home = multistatus(responseNode(
      '/principals/u/',
      '<c:calendar-home-set><d:href>/caldav/u/</d:href></c:calendar-home-set>',
    ));
    const collections = multistatus(responseNode(
      '/caldav/u/a/',
      '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>A</d:displayname>',
    ), responseNode(
      'https://otro.example/ajeno/',
      '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Ajeno</d:displayname>',
    ));
    const { http, requests } = fakeHttp([response(principal), response(home), response(collections)]);
    await assert.rejects(
      client(http).discover('https://cal.example'),
      (err: unknown) => err instanceof DavError && err.kind === 'protocol' && /otro servidor/.test(err.message),
    );
    assert.equal(requests.some((request) => request.url.includes('otro.example')), false);
  });
});
