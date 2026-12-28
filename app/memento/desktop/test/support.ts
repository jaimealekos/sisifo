// Utilidades compartidas por las pruebas de `desktop`: carpeta temporal, `HostEnv` falso
// y un servidor CalDAV en memoria que imita las respuestas que espera `core/dav`.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { HttpFn, HttpRequest, HttpResponse } from '@memento/core';
import type { HostCrypto } from '../src/host/secrets.ts';
import type { HostEnv } from '../src/host/host.ts';

/** Modo fijo «protegido por Windows» para los cifrados falsos. */
const fixedMode = {
  portable: () => false,
  setPortable: async () => {},
  discardKey: async () => {},
};

/** Cifrado falso reversible; el texto cifrado no contiene el original en claro. */
export const fakeCrypto: HostCrypto = {
  ...fixedMode,
  available: () => true,
  encrypt: (text: string): string => Buffer.from(text, 'utf8').toString('base64'),
  decrypt: (b64: string): string => Buffer.from(b64, 'base64').toString('utf8'),
};

/** Cifrado no disponible: no se guarda nada. */
export const unavailableCrypto: HostCrypto = {
  ...fixedMode,
  available: () => false,
  encrypt: () => {
    throw new Error('sin cifrado');
  },
  decrypt: () => {
    throw new Error('sin cifrado');
  },
};

export async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'memento-host-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

export interface EnvOptions extends Partial<HostEnv> {
  http?: HttpFn;
}

/** `HostEnv` falso con reloj y zona fijos. */
export function makeEnv(dataDir: string, options: EnvOptions = {}): HostEnv {
  let seed = 0;
  const base: HostEnv = {
    dataDir,
    http: async () => ({ status: 200, headers: {}, body: '' }),
    crypto: fakeCrypto,
    notify: () => {},
    openExternal: async () => {},
    pickOpenIcs: async () => null,
    pickSaveIcs: async () => null,
    setLoginItem: () => {},
    showWindow: () => {},
    sendCommand: () => {},
    now: () => Date.UTC(2026, 0, 15, 9, 0, 0),
    timeZone: () => 'Europe/Madrid',
    random: (bytes: number) => {
      const out = new Uint8Array(bytes);
      for (let i = 0; i < bytes; i += 1) out[i] = (seed + i * 31 + 7) & 0xff;
      seed += 1;
      return out;
    },
  };
  return { ...base, ...options };
}

// --- Servidor CalDAV en memoria --------------------------------------------

export interface FakeResource {
  href: string;
  etag: string;
  ics: string;
}

export interface FakeCollection {
  url: string;
  name: string;
  color: string;
  readOnly: boolean;
  ctag: string;
  resources: FakeResource[];
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function targetOf(href: string): string {
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  } catch {
    return href;
  }
}

function multistatus(items: string[]): string {
  return '<?xml version="1.0" encoding="utf-8"?>'
    + '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"'
    + ' xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/">'
    + items.join('')
    + '</d:multistatus>';
}

function response(href: string, props: string, status = 200): string {
  return `<d:response><d:href>${escapeXml(href)}</d:href><d:propstat><d:prop>${props}</d:prop>`
    + `<d:status>HTTP/1.1 ${status} OK</d:status></d:propstat></d:response>`;
}

export class FakeCalDav {
  readonly collections: FakeCollection[] = [];
  unauthorized = false;
  rejectProppatch = false;
  infoCalls = 0;
  /** URLs que responden 400 a todo, como la raíz `https://calendar.zoho.eu/caldav/`. */
  readonly badRequestUrls = new Set<string>();
  /** URLs que responden 401 sea cual sea la contraseña, como `/.well-known/caldav` de Zoho. */
  readonly unauthorizedUrls = new Set<string>();
  /** Sin descubrimiento: `current-user-principal` responde 404. */
  noDiscovery = false;

  addCollection(url: string, name: string, color: string, readOnly = false): FakeCollection {
    const collection: FakeCollection = { url, name, color, readOnly, ctag: 'ctag-0', resources: [] };
    this.collections.push(collection);
    return collection;
  }

  addResource(collection: FakeCollection, href: string, etag: string, ics: string): void {
    collection.resources.push({ href, etag, ics });
    collection.ctag = `ctag-${collection.resources.length}`;
  }

  private findCollection(url: string): FakeCollection | null {
    let best: FakeCollection | null = null;
    for (const collection of this.collections) {
      if (url.startsWith(collection.url) && (best === null || collection.url.length > best.url.length)) {
        best = collection;
      }
    }
    return best;
  }

  handle = async (req: HttpRequest): Promise<HttpResponse> => {
    if (this.unauthorized) return { status: 401, headers: {}, body: '' };
    if (this.badRequestUrls.has(req.url)) return { status: 400, headers: {}, body: '' };
    if (this.unauthorizedUrls.has(req.url)) return { status: 401, headers: {}, body: '' };
    const body = req.body ?? '';
    if (this.noDiscovery && req.method === 'PROPFIND' && body.includes('current-user-principal')) {
      return { status: 404, headers: {}, body: '' };
    }

    if (req.method === 'PROPFIND' && body.includes('current-user-principal')) {
      return this.xml(207, multistatus([response(req.url, '<d:current-user-principal><d:href>/principals/user/</d:href></d:current-user-principal>')]));
    }
    if (req.method === 'PROPFIND' && body.includes('calendar-home-set')) {
      return this.xml(207, multistatus([response(req.url, '<c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set>')]));
    }
    if (req.method === 'PROPFIND' && body.includes('supported-calendar-component-set')) {
      const items = this.collections.map((collection) => response(
        collection.url,
        `<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>`
        + `<d:displayname>${escapeXml(collection.name)}</d:displayname>`
        + `<a:calendar-color>${collection.color}</a:calendar-color>`
        + `<cs:getctag>${collection.ctag}</cs:getctag>`
        + '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
      ));
      return this.xml(207, multistatus(items));
    }

    const collection = this.findCollection(req.url);
    if (collection === null) return { status: 404, headers: {}, body: '' };

    if (req.method === 'PROPFIND') {
      this.infoCalls += 1;
      const privileges = collection.readOnly
        ? '<d:privilege><d:read/></d:privilege>'
        : '<d:privilege><d:write/></d:privilege>';
      return this.xml(207, multistatus([response(
        req.url,
        `<d:displayname>${escapeXml(collection.name)}</d:displayname>`
        + `<a:calendar-color>${collection.color}</a:calendar-color>`
        + `<cs:getctag>${collection.ctag}</cs:getctag>`
        + `<d:current-user-privilege-set>${privileges}</d:current-user-privilege-set>`,
      )]));
    }

    if (req.method === 'REPORT') {
      const requested = [...body.matchAll(/<d:href>([^<]*)<\/d:href>/g)].map((match) => match[1] ?? '');
      const wanted = body.includes('calendar-multiget')
        ? collection.resources.filter((resource) => requested.includes(targetOf(resource.href)))
        : collection.resources;
      const items = wanted.map((resource) => response(
        resource.href,
        `<d:getetag>"${resource.etag}"</d:getetag>`
        + (body.includes('calendar-multiget') ? `<c:calendar-data>${escapeXml(resource.ics)}</c:calendar-data>` : ''),
      ));
      return this.xml(207, multistatus(items));
    }

    if (req.method === 'PUT') {
      const existing = collection.resources.find((resource) => targetOf(resource.href) === targetOf(req.url));
      const etag = existing === undefined ? `e${collection.resources.length + 1}` : existing.etag;
      if (existing === undefined) {
        collection.resources.push({ href: req.url, etag, ics: body });
      } else {
        existing.ics = body;
      }
      collection.ctag = `${collection.ctag}-p`;
      return { status: existing === undefined ? 201 : 204, headers: { etag: `"${etag}"` }, body: '' };
    }

    if (req.method === 'DELETE') {
      const index = collection.resources.findIndex((resource) => targetOf(resource.href) === targetOf(req.url));
      if (index !== -1) collection.resources.splice(index, 1);
      collection.ctag = `${collection.ctag}-d`;
      return { status: 204, headers: {}, body: '' };
    }

    if (req.method === 'PROPPATCH') {
      if (this.rejectProppatch) return { status: 403, headers: {}, body: '' };
      return this.xml(207, multistatus([response(req.url, '<d:displayname/><a:calendar-color/>')]));
    }

    return { status: 501, headers: {}, body: '' };
  };

  private xml(status: number, body: string): HttpResponse {
    return { status, headers: { 'content-type': 'application/xml; charset=utf-8' }, body };
  }
}

/** VEVENT en UTC para las pruebas. */
export function icsEvent(uid: string, summary: string, start: string, end: string, location = ''): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Memento//pruebas//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTAMP:20260101T000000Z',
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${summary}`,
  ];
  if (location !== '') lines.push(`LOCATION:${location}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** Cede el turno al bucle de eventos para que avancen las promesas pendientes. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}
