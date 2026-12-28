// Fábricas de Provider: CalDAV (Zoho Basic / Google Bearer) y suscripciones .ics de solo lectura.

import { createHash } from 'node:crypto';
import { t } from './i18n/index.ts';
import {
  CalDavClient,
  DavError,
  canForwardAuthorization,
  classifyStatus,
  hostOf,
  type CollectionInfo,
  type HttpFn,
  type HttpResponse,
} from './dav/index.ts';
import { splitCalendar } from './ical/index.ts';
import type { CalendarConfig, StoredResource } from './model.ts';

export interface Provider {
  readonly writable: boolean;                                  // false en ics
  info(): Promise<CollectionInfo>;
  listEtags(): Promise<Map<string, string>>;
  fetch(hrefs: string[]): Promise<StoredResource[]>;
  put(href: string, ics: string, etag: string | null, opts?: { force?: boolean }): Promise<string | null>;
  remove(href: string, etag: string | null): Promise<void>;
  setProperties(props: { displayName?: string; color?: string }): Promise<boolean>;
}

function hash16(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

function httpsUrl(url: string): string {
  return url.replace(/^webcal:\/\//i, 'https://');
}

/** Deshace los escapes de texto iCalendar (RFC 5545 §3.3.11). */
function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_full: string, escaped: string): string =>
    escaped === 'n' || escaped === 'N' ? '\n' : escaped);
}

/** Busca una propiedad del VCALENDAR desplegando las continuaciones. */
function propertyOf(ics: string, name: string): string | null {
  const unfolded = ics.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  for (const line of unfolded.split(/\r\n|\n|\r/)) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).split(';')[0]!.toUpperCase();
    if (key === name) return unescapeText(line.slice(colon + 1));
  }
  return null;
}

function headerOf(headers: Record<string, string>, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name && value !== '') return value;
  }
  return null;
}

function unquote(value: string | null): string | null {
  if (value === null) return null;
  let trimmed = value.trim();
  if (trimmed.startsWith('W/')) trimmed = trimmed.slice(2);
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isCalendar(body: string): boolean {
  return body.replace(/^\uFEFF/, '').trimStart().startsWith('BEGIN:VCALENDAR');
}

export function newResourceHref(cal: CalendarConfig, uid: string): string {
  return `${cal.url}${encodeURIComponent(uid)}.ics`;
}

export function calDavProvider(
  http: HttpFn,
  cal: CalendarConfig,
  authorization: () => Promise<string>,
): Provider {
  const client = new CalDavClient(http, authorization);
  // El `href` lo dicta el servidor y puede venir de la caché o de la cola: se comprueba al escribir.
  const assertSameServer = (href: string): void => {
    if (canForwardAuthorization(cal.url, href)) return;
    throw new DavError('protocol', href, null,
      t('El evento {href} no está en el servidor de su calendario ({host}); no se envía la contraseña.', {
        href,
        host: hostOf(cal.url),
      }));
  };
  return {
    writable: !cal.readOnly,
    info: () => client.info(cal.url),
    listEtags: () => client.listEtags(cal.url),
    fetch: (hrefs) => client.multiget(cal.url, hrefs),
    put: async (href, ics, etag, opts) => {
      assertSameServer(href);
      return client.put(href, ics, etag, opts);
    },
    remove: async (href, etag) => {
      assertSameServer(href);
      return client.remove(href, etag);
    },
    setProperties: (props) => client.setProperties(cal.url, props),
  };
}

class IcsProvider implements Provider {
  readonly writable = false;
  readonly #http: HttpFn;
  readonly #cal: CalendarConfig;
  #cache: { body: string; headers: Record<string, string> } | null = null;

  constructor(http: HttpFn, cal: CalendarConfig) {
    this.#http = http;
    this.#cal = cal;
  }

  async #load(): Promise<{ body: string; headers: Record<string, string> }> {
    if (this.#cache !== null) return this.#cache;
    const url = httpsUrl(this.#cal.url);
    let response: HttpResponse;
    try {
      response = await this.#http({ method: 'GET', url, headers: {} });
    } catch (cause) {
      throw new DavError('network', url, null, t('Sin conexión con {host}.', { host: hostOf(url) }), cause);
    }
    const statusError = classifyStatus(response.status, url);
    if (statusError !== null) throw statusError;
    if (!isCalendar(response.body)) {
      throw new DavError('protocol', url, response.status, t('La URL no devuelve un calendario .ics.'));
    }
    this.#cache = { body: response.body, headers: response.headers };
    return this.#cache;
  }

  /** Divide el cuerpo en recursos con su href y etag; un .ics ilegible es un error de protocolo. */
  #resourcesOf(body: string): Array<{ href: string; etag: string; ics: string }> {
    let parts: Array<{ uid: string; ics: string }>;
    try {
      parts = splitCalendar(body);
    } catch (cause) {
      throw new DavError('protocol', this.#cal.url, null, t('La URL no devuelve un calendario .ics.'), cause);
    }
    return parts.map(({ uid, ics }) => ({
      href: `${this.#cal.url}#${encodeURIComponent(uid)}`,
      etag: hash16(ics),
      ics,
    }));
  }

  async info(): Promise<CollectionInfo> {
    this.#cache = null; // cada ronda arranca con una descarga nueva
    const { body, headers } = await this.#load();
    return {
      displayName: propertyOf(body, 'X-WR-CALNAME'),
      color: propertyOf(body, 'X-APPLE-CALENDAR-COLOR'),
      ctag: unquote(headerOf(headers, 'etag'))
        ?? headerOf(headers, 'last-modified')
        ?? hash16(body),
      readOnly: true,
      isCalendar: true,
    };
  }

  async listEtags(): Promise<Map<string, string>> {
    const { body } = await this.#load();
    const etags = new Map<string, string>();
    for (const { href, etag } of this.#resourcesOf(body)) etags.set(href, etag);
    return etags;
  }

  async fetch(hrefs: string[]): Promise<StoredResource[]> {
    const { body } = await this.#load();
    const byHref = new Map<string, StoredResource>();
    for (const { href, etag, ics } of this.#resourcesOf(body)) {
      byHref.set(href, { href, etag, ics });
    }
    return hrefs.flatMap((href) => {
      const resource = byHref.get(href);
      return resource === undefined ? [] : [resource];
    });
  }

  async put(_href: string, _ics: string, _etag: string | null, _opts?: { force?: boolean }): Promise<string | null> {
    throw new DavError('forbidden', this.#cal.url, null, t('Las suscripciones .ics son de solo lectura.'));
  }

  async remove(_href: string, _etag: string | null): Promise<void> {
    throw new DavError('forbidden', this.#cal.url, null, t('Las suscripciones .ics son de solo lectura.'));
  }

  async setProperties(_props: { displayName?: string; color?: string }): Promise<boolean> {
    throw new DavError('forbidden', this.#cal.url, null, t('Las suscripciones .ics son de solo lectura.'));
  }
}

export function icsProvider(http: HttpFn, cal: CalendarConfig): Provider {
  return new IcsProvider(http, cal);
}
