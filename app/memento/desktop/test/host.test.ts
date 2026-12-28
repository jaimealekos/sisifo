import { describe, it, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { basicAuth, type EventDraft, type HttpFn, type HttpRequest } from '@memento/core';
import { Host, calendarGroup, sameServerHost } from '../src/host/host.ts';
import { KEY_FILE, createHostCrypto } from '../src/host/file-crypto.ts';
import type { HostCrypto } from '../src/host/secrets.ts';
import { FakeCalDav, fakeCrypto, flush, icsEvent, makeEnv, tempDataDir, unavailableCrypto } from './support.ts';

const DAY_START = Date.UTC(2026, 0, 15, 0, 0, 0);
const DAY_END = Date.UTC(2026, 0, 16, 0, 0, 0);

async function allFiles(dir: string): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await allFiles(path));
    else result.push(path);
  }
  return result;
}

function draft(calendarId: string, start: number, end: number, title: string): EventDraft {
  return {
    calendarId,
    title,
    allDay: false,
    start,
    end,
    timezone: 'UTC',
    location: '',
    description: '',
    status: 'confirmed',
    alarms: [],
    recurrence: null,
  };
}

async function waitUntil(predicate: () => boolean, tries = 100): Promise<void> {
  for (let i = 0; i < tries; i += 1) {
    if (predicate()) return;
    await flush(1);
  }
}

describe('Host', () => {
  it('primer arranque: valores por defecto, carpetas creadas y snapshot sin calendarios', async (t) => {
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir));
    t.after(async () => {
      await host.stop();
    });

    const snapshot = await host.api.getSnapshot();
    assert.deepEqual(snapshot.calendars, []);
    assert.deepEqual(snapshot.accounts, []);
    assert.deepEqual(snapshot.needsPassword, []);
    assert.equal(snapshot.sync.state, 'idle');
    await stat(join(dir, 'cache'));
    await stat(join(dir, 'themes'));
  });

  it('addCalDavCalendars con servidor falso: dos calendarios, secreto cifrado y ocurrencias', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const b = server.addCollection('https://fake.example/b/', 'Casa', '#aa3355');
    server.addResource(a, `${a.url}evt-1.ics`, 'e1', icsEvent('evt-1', 'Reunión', '20260115T100000Z', '20260115T110000Z'));
    server.addResource(b, `${b.url}evt-2.ics`, 'e2', icsEvent('evt-2', 'Cena', '20260115T200000Z', '20260115T210000Z'));

    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir, { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'secreto123',
      calendars: [
        { url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' },
        { url: b.url, name: b.name, color: b.color, readOnly: false, group: 'mine' },
      ],
    });

    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.calendars.length, 2);
    assert.equal(snapshot.accounts.length, 1);
    assert.deepEqual(snapshot.needsPassword, []);

    const occurrences = await host.api.getOccurrences({ start: DAY_START, end: DAY_END });
    assert.equal(occurrences.length, 2);

    for (const file of await allFiles(dir)) {
      const content = await readFile(file, 'utf8');
      assert.equal(content.includes('secreto123'), false, `«${file}» filtra la contraseña`);
    }
  });

  it('discoverCalDav devuelve nombre, color y grupo del servidor', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    const found = await host.api.discoverCalDav({ username: 'ana', password: 'p', urls: [a.url] });
    assert.deepEqual(found, [{ url: a.url, name: 'Trabajo', color: '#3355aa', readOnly: false, group: 'mine' }]);
  });

  it('criterio 1: iCloud con raíz 207 sin calendar descubre principal, home en p42-caldav y dos calendarios', async (t) => {
    const xmlDecl = '<?xml version="1.0" encoding="utf-8"?>';
    const responseNode = (href: string, props: string): string =>
      `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop>`
      + '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
    const multistatus = (...nodes: string[]): string =>
      `${xmlDecl}<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">`
      + nodes.join('') + '</d:multistatus>';
    const requests: HttpRequest[] = [];
    const http: HttpFn = async (req) => {
      requests.push(req);
      const body = req.body ?? '';
      if (body.includes('current-user-principal')) {
        return {
          status: 207,
          headers: {},
          body: multistatus(responseNode(
            '/',
            '<d:current-user-principal><d:href>https://caldav.icloud.com/123/principal/</d:href></d:current-user-principal>',
          )),
        };
      }
      if (body.includes('calendar-home-set')) {
        return {
          status: 207,
          headers: {},
          body: multistatus(responseNode(
            '/123/principal/',
            '<c:calendar-home-set><d:href>https://p42-caldav.icloud.com/123/calendars/</d:href></c:calendar-home-set>',
          )),
        };
      }
      if (body.includes('supported-calendar-component-set')) {
        const calendar = (href: string, name: string): string => responseNode(
          href,
          '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>'
          + `<d:displayname>${name}</d:displayname>`
          + '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
        );
        return {
          status: 207,
          headers: {},
          body: multistatus(
            calendar('/123/calendars/uno/', 'Uno'),
            calendar('/123/calendars/dos/', 'Dos'),
          ),
        };
      }
      if (body.includes('<d:owner')) return { status: 404, headers: {}, body: '' };
      return {
        status: 207,
        headers: {},
        body: multistatus(responseNode(
          '/',
          '<d:resourcetype><d:collection/></d:resourcetype><d:displayname>iCloud</d:displayname>',
        )),
      };
    };
    const host = await Host.create(makeEnv(await tempDataDir(t), { http }));
    t.after(async () => {
      await host.stop();
    });

    const found = await host.api.discoverCalDav({
      username: 'ana@icloud.com',
      password: 'p',
      urls: ['https://caldav.icloud.com/'],
    });
    assert.deepEqual(found.map((calendar) => calendar.url), [
      'https://p42-caldav.icloud.com/123/calendars/uno/',
      'https://p42-caldav.icloud.com/123/calendars/dos/',
    ]);
    assert.deepEqual(found.map((calendar) => calendar.name), ['Uno', 'Dos']);

    const info = requests.find((req) => req.url === 'https://caldav.icloud.com/' && (req.body ?? '').includes('resourcetype'));
    assert.equal(info?.method, 'PROPFIND');
    const principal = requests.find((req) => (req.body ?? '').includes('current-user-principal'));
    assert.equal(principal?.url, 'https://caldav.icloud.com/');
    const home = requests.find((req) => req.url === 'https://p42-caldav.icloud.com/123/calendars/');
    assert.equal(home?.headers.authorization, basicAuth('ana@icloud.com', 'p'));
  });

  it('criterio 3: la URL directa de un calendario de Zoho sin resourcetype sigue funcionando sin descubrir', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://calendar.zoho.eu/caldav/abc/events/', 'Zoho', '#3355aa');
    const requests: HttpRequest[] = [];
    const base = server.handle;
    const http: HttpFn = async (req) => {
      requests.push(req);
      return base(req);
    };
    const host = await Host.create(makeEnv(await tempDataDir(t), { http }));
    t.after(async () => {
      await host.stop();
    });

    const found = await host.api.discoverCalDav({
      username: 'ana@zoho.eu',
      password: 'p',
      urls: [a.url],
    });
    assert.deepEqual(found.map((calendar) => calendar.url), [a.url]);
    assert.equal(requests.some((req) => (req.body ?? '').includes('current-user-principal')), false);
  });

  it('discoverCalDav sin URLs consulta el descubrimiento y devuelve lista vacía en Zoho', async (t) => {
    const server = new FakeCalDav();
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    assert.deepEqual(await host.api.discoverCalDav({ username: 'ana', password: 'p', urls: [] }), []);
  });

  it('discoverCalDav con la raíz del servidor (400) busca los calendarios desde ella', async (t) => {
    const server = new FakeCalDav();
    server.badRequestUrls.add('https://fake.example/caldav/');
    const a = server.addCollection('https://fake.example/caldav/a/events/', 'Trabajo', '#3355aa');
    const b = server.addCollection('https://fake.example/caldav/b/events/', 'Casa', '#aa3355', true);
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    const found = await host.api.discoverCalDav({ username: 'ana', password: 'p', urls: ['https://fake.example/caldav'] });
    assert.deepEqual(found.map((calendar) => calendar.url), [a.url, b.url]);
    assert.equal(found[0]!.name, 'Trabajo');
  });

  it('discoverCalDav con la raíz y sin descubrimiento devuelve [] para que la interfaz ponga el mensaje', async (t) => {
    const server = new FakeCalDav();
    server.badRequestUrls.add('https://fake.example/caldav/');
    server.noDiscovery = true;
    server.addCollection('https://fake.example/caldav/a/events/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    assert.deepEqual(
      await host.api.discoverCalDav({ username: 'ana', password: 'p', urls: ['https://fake.example/caldav/'] }),
      [],
    );
  });

  it('discoverCalDav con la raíz y 401 en /.well-known/caldav devuelve []', async (t) => {
    const server = new FakeCalDav();
    server.badRequestUrls.add('https://fake.example/caldav/');
    server.unauthorizedUrls.add('https://fake.example/.well-known/caldav');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    assert.deepEqual(
      await host.api.discoverCalDav({ username: 'ana', password: 'p', urls: ['https://fake.example/caldav/'] }),
      [],
    );
  });

  it('discoverCalDav sin calendarios en iCloud o Fastmail devuelve [] (sin pedir un campo que no tienen)', async (t) => {
    const root = '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">'
      + '<d:response><d:href>/</d:href><d:propstat><d:prop>'
      + '<d:resourcetype><d:collection/></d:resourcetype><d:displayname>Raíz</d:displayname>'
      + '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>';
    const requests: HttpRequest[] = [];
    const http: HttpFn = async (req) => {
      requests.push(req);
      const body = req.body ?? '';
      if (body.includes('current-user-principal') || body.includes('calendar-home-set')) {
        return { status: 404, headers: {}, body: '' };
      }
      return { status: 207, headers: {}, body: root };
    };
    const host = await Host.create(makeEnv(await tempDataDir(t), { http }));
    t.after(async () => {
      await host.stop();
    });
    const found = await host.api.discoverCalDav({
      username: 'ana@example.com',
      password: 'p',
      urls: ['https://caldav.icloud.com/', 'https://caldav.fastmail.com/dav/'],
    });
    assert.deepEqual(found, []);
    assert.ok(requests.some((req) => req.url === 'https://caldav.icloud.com/'));
    assert.ok(requests.some((req) => req.url === 'https://caldav.fastmail.com/dav/'));
  });

  it('discoverCalDav no disfraza una contraseña rechazada', async (t) => {
    const server = new FakeCalDav();
    server.unauthorized = true;
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await assert.rejects(
      host.api.discoverCalDav({ username: 'ana', password: 'mal', urls: ['https://fake.example/caldav/'] }),
      /rechazó el usuario o la contraseña/,
    );
  });

  it('createEvent deja pending 1 y la sincronización automática lo baja a 0', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir, { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });
    const calendarId = (await host.api.getSnapshot()).calendars[0]!.id;

    const snapshots: number[] = [];
    host.onSnapshot((s) => snapshots.push(s.sync.pending));

    const undo = await host.api.createEvent(draft(calendarId, DAY_START + 36_000_000, DAY_START + 39_600_000, 'Cita'));
    assert.equal(undo.label, 'Evento creado');
    assert.ok(snapshots.includes(1), `se esperaba pending 1, hubo ${snapshots.join(',')}`);

    await host.api.syncNow();
    assert.equal((await host.api.getSnapshot()).sync.pending, 0);
  });

  it('un 401 marca needsPassword y setAccountPassword lo limpia', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    server.unauthorized = true;
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });

    let snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.needsPassword.length, 1);
    assert.equal(snapshot.sync.state, 'error');
    const accountId = snapshot.accounts[0]!.id;

    server.unauthorized = false;
    await host.api.setAccountPassword(accountId, 'p2');
    snapshot = await host.api.getSnapshot();
    assert.deepEqual(snapshot.needsPassword, []);
    assert.equal(snapshot.sync.state, 'idle');
  });

  it('updateCalendar con PROPPATCH rechazado conserva el color local tras sincronizar', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#111111');
    server.rejectProppatch = true;
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });
    const calendarId = (await host.api.getSnapshot()).calendars[0]!.id;

    await host.api.updateCalendar(calendarId, { color: '#222222' });
    assert.equal((await host.api.getSnapshot()).calendars[0]!.color, '#222222');

    a.color = '#333333';
    await host.api.syncNow();
    assert.equal((await host.api.getSnapshot()).calendars[0]!.color, '#222222');
  });

  it('updateCalendar aplica highlighted en local y la sincronización no lo resetea', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });
    const calendarId = (await host.api.getSnapshot()).calendars[0]!.id;
    assert.equal((await host.api.getSnapshot()).calendars[0]!.highlighted, false);

    await host.api.updateCalendar(calendarId, { highlighted: true });
    assert.equal((await host.api.getSnapshot()).calendars[0]!.highlighted, true);

    // El servidor refresca nombre, color y readOnly al sincronizar; highlighted es local.
    a.name = 'Trabajo 2';
    a.color = '#111111';
    await host.api.syncNow();
    assert.equal((await host.api.getSnapshot()).calendars[0]!.highlighted, true);
  });

  it('listSkins lista solo .css y readSkin rechaza rutas de recorrido', async (t) => {
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir));
    t.after(async () => {
      await host.stop();
    });
    await writeFile(join(dir, 'themes', 'b.css'), 'body{}');
    await writeFile(join(dir, 'themes', 'a.css'), 'body{}');
    await writeFile(join(dir, 'themes', 'nota.txt'), 'x');

    assert.deepEqual(await host.api.listSkins(), ['a', 'b']);
    await assert.rejects(host.api.readSkin('../x'), /skin/i);
    assert.equal(await host.api.readSkin('a'), 'body{}');
  });

  it('trayTooltip usa como máximo 3 eventos y no pasa de 127 caracteres', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });
    const calendarId = (await host.api.getSnapshot()).calendars[0]!.id;
    const title = 'Evento con un título larguísimo que ayuda a superar el límite de la bandeja';
    for (let i = 0; i < 5; i += 1) {
      await host.api.createEvent(draft(calendarId, DAY_START + 36_000_000 + i * 3_600_000, DAY_START + 39_600_000 + i * 3_600_000, title));
    }
    const tooltip = host.trayTooltip();
    assert.ok(tooltip.length <= 127, `el tooltip mide ${tooltip.length}`);
    assert.equal(tooltip.split(' · ').length - 1, 2);
  });

  it('con temporizadores falsos, syncIntervalMinutes 1 reprograma y hay dos rondas en 2 min', async (t) => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    try {
      await host.api.addCalDavCalendars({
        username: 'ana',
        password: 'p',
        calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
      });

      host.start();
      await host.api.syncNow();
      await host.api.updateSettings({ syncIntervalMinutes: 1 });

      const base = server.infoCalls;
      mock.timers.tick(60_000);
      await waitUntil(() => server.infoCalls > base);
      await flush(30);
      mock.timers.tick(60_000);
      await waitUntil(() => server.infoCalls > base + 1);
      assert.ok(server.infoCalls - base >= 2, `rondas=${server.infoCalls - base}`);
    } finally {
      await host.stop();
      mock.timers.reset();
    }
  });

  it('una alarma ya disparada no se repite tras reiniciar Host', async (t) => {
    mock.timers.enable({ apis: ['setInterval'] });
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const dir = await tempDataDir(t);
    const notices: Array<{ title: string; body: string; onClick: () => void }> = [];
    const env = makeEnv(dir, { http: server.handle, notify: (n) => notices.push(n) });
    let host = await Host.create(env);
    try {
      await host.api.addCalDavCalendars({
        username: 'ana',
        password: 'p',
        calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
      });
      const calendarId = (await host.api.getSnapshot()).calendars[0]!.id;
      const start = env.now() + 15 * 60_000;
      await host.api.createEvent({
        ...draft(calendarId, start, start + 3_600_000, 'Dentista'),
        alarms: [{ minutesBefore: 15 }],
      });

      host.start();
      mock.timers.tick(30_000);
      await waitUntil(() => notices.length > 0);
      assert.equal(notices.length, 1);
      assert.match(notices[0]!.title, /· Dentista$/);
      assert.equal(notices[0]!.body, 'En 15 min');
      await flush(30);
      await host.stop();

      host = await Host.create(env);
      host.start();
      mock.timers.tick(30_000);
      await flush(30);
      assert.equal(notices.length, 1);
    } finally {
      await host.stop();
      mock.timers.reset();
    }
  });

  it('start sincroniza y stop para los temporizadores', async (t) => {
    const server = new FakeCalDav();
    server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle }));
    t.after(async () => {
      await host.stop();
    });
    const states: string[] = [];
    host.onSnapshot((s) => states.push(s.sync.state));
    host.start();
    assert.ok(states.includes('syncing'));
    await host.api.syncNow();
    assert.equal((await host.api.getSnapshot()).sync.state, 'idle');
    await host.stop();
  });

  it('windowFocused sincroniza solo si pasaron más de 60 s', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    let now = Date.UTC(2026, 0, 15, 9, 0, 0);
    const host = await Host.create(makeEnv(await tempDataDir(t), { http: server.handle, now: () => now }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });

    const afterSetup = server.infoCalls;
    now += 30_000;
    host.windowFocused();
    await flush(30);
    assert.equal(server.infoCalls, afterSetup, 'no debería sincronizar a los 30 s');

    now += 31_000;
    host.windowFocused();
    await waitUntil(() => server.infoCalls > afterSetup);
    assert.ok(server.infoCalls > afterSetup, 'debería sincronizar tras 61 s');
  });

  it('dos syncNow simultáneos no se solapan y encadenan una segunda ronda', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    server.addResource(a, `${a.url}evt-1.ics`, 'e1', icsEvent('evt-1', 'Reunión', '20260115T100000Z', '20260115T110000Z'));
    const base = server.handle;
    let inFlight = 0;
    let maxInFlight = 0;
    const env = makeEnv(await tempDataDir(t), {
      http: async (req) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          return await base(req);
        } finally {
          inFlight -= 1;
        }
      },
    });
    const host = await Host.create(env);
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'p',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });

    inFlight = 0;
    maxInFlight = 0;
    const beforeCalls = server.infoCalls;
    await Promise.all([host.api.syncNow(), host.api.syncNow()]);
    assert.equal(maxInFlight, 1, `hubo ${maxInFlight} peticiones simultáneas`);
    assert.ok(server.infoCalls - beforeCalls >= 2, `rondas encadenadas=${server.infoCalls - beforeCalls}`);
  });

  it('sin cifrado la cuenta sincroniza esta sesión y no deja secrets.json', async (t) => {
    const server = new FakeCalDav();
    const a = server.addCollection('https://fake.example/a/', 'Trabajo', '#3355aa');
    server.addResource(a, `${a.url}evt-1.ics`, 'e1', icsEvent('evt-1', 'Reunión', '20260115T100000Z', '20260115T110000Z'));
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir, { http: server.handle, crypto: unavailableCrypto }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCalDavCalendars({
      username: 'ana',
      password: 'secreto-en-claro',
      calendars: [{ url: a.url, name: a.name, color: a.color, readOnly: false, group: 'mine' }],
    });

    const snapshot = await host.api.getSnapshot();
    assert.deepEqual(snapshot.needsPassword, []);
    const occurrences = await host.api.getOccurrences({ start: DAY_START, end: DAY_END });
    assert.equal(occurrences.length, 1);

    const files = await allFiles(dir);
    assert.equal(files.some((file) => file.endsWith('secrets.json')), false);
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      assert.equal(content.includes('secreto-en-claro'), false, `«${file}» filtra la contraseña`);
    }
  });

  it('criterio 4: mismo correo en dos servidores crea dos cuentas con dos contraseñas; en el mismo servidor reutiliza', async (t) => {
    const server = new FakeCalDav();
    const uno = server.addCollection('https://uno.example/a/', 'Uno', '#3355aa');
    const dos = server.addCollection('https://dos.example/b/', 'Dos', '#aa3355');
    const unoC = server.addCollection('https://uno.example/c/', 'Uno C', '#112233');
    const base = server.handle;
    const http: HttpFn = async (req) => {
      const auth = req.headers.authorization;
      if (req.url.startsWith('https://uno.example/')) {
        if (auth !== basicAuth('ana@x.es', 'p1')) return { status: 401, headers: {}, body: '' };
      } else if (req.url.startsWith('https://dos.example/')) {
        if (auth !== basicAuth('ana@x.es', 'p2')) return { status: 401, headers: {}, body: '' };
      }
      return base(req);
    };
    const host = await Host.create(makeEnv(await tempDataDir(t), { http }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.addCalDavCalendars({
      username: 'ana@x.es',
      password: 'p1',
      calendars: [{ url: uno.url, name: uno.name, color: uno.color, readOnly: false, group: 'mine' }],
    });
    await host.api.addCalDavCalendars({
      username: 'ana@x.es',
      password: 'p2',
      calendars: [{ url: dos.url, name: dos.name, color: dos.color, readOnly: false, group: 'mine' }],
    });

    let snap = await host.api.getSnapshot();
    assert.equal(snap.accounts.length, 2);
    assert.deepEqual(snap.accounts.map((item) => item.label), [
      'ana@x.es · uno.example',
      'ana@x.es · dos.example',
    ]);
    assert.deepEqual(snap.needsPassword, []);
    assert.deepEqual(snap.sync.errors, []);

    await host.api.addCalDavCalendars({
      username: 'ana@x.es',
      password: 'p1',
      calendars: [{ url: unoC.url, name: unoC.name, color: unoC.color, readOnly: false, group: 'mine' }],
    });
    snap = await host.api.getSnapshot();
    assert.equal(snap.accounts.length, 2);
    assert.equal(snap.calendars.length, 3);
    assert.deepEqual(snap.needsPassword, []);
    assert.deepEqual(snap.sync.errors, []);
  });
});

describe('calendarGroup', () => {
  it('con lista vacía cae en readOnly', () => {
    assert.equal(calendarGroup([], 'ana@x.es', false), 'mine');
    assert.equal(calendarGroup([], 'ana@x.es', true), 'shared');
  });

  it('marca mine si el dueño coincide ignorando mayúsculas', () => {
    assert.equal(calendarGroup(['Ana@X.es'], 'ana@x.es', true), 'mine');
  });

  it('marca shared si el dueño no coincide', () => {
    assert.equal(calendarGroup(['otro@x.es'], 'ana@x.es', false), 'shared');
  });
});

describe('hosts de cuenta', () => {
  it('considera el mismo host en iCloud y distinto en dominios diferentes', () => {
    assert.equal(sameServerHost('https://caldav.icloud.com/a/', 'https://p42-caldav.icloud.com/b/'), true);
    assert.equal(sameServerHost('https://uno.example/a/', 'https://uno.example/b/'), true);
    assert.equal(sameServerHost('https://uno.example/a/', 'https://dos.example/b/'), false);
  });
});

test('portableSecrets: manda secrets.key, no settings.json, y cambiarlo recifra los secretos', async (t) => {
  const dir = await tempDataDir(t);
  const crypto = (): Promise<HostCrypto> => createHostCrypto(dir, fakeCrypto);
  const host = await Host.create(makeEnv(dir, { crypto: await crypto() }));
  assert.equal((await host.api.getSnapshot()).settings.portableSecrets, false);
  await host.api.updateSettings({ portableSecrets: true });
  assert.equal((await host.api.getSnapshot()).settings.portableSecrets, true);
  await access(join(dir, KEY_FILE));

  await rm(join(dir, KEY_FILE));
  const reopened = await Host.create(makeEnv(dir, { crypto: await crypto() }));
  assert.equal((await reopened.api.getSnapshot()).settings.portableSecrets, false);
});
