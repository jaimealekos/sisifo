// Construcción de peticiones XML y lectura de multistatus CalDAV/WebDAV.
// fast-xml-parser sin prefijos de namespace: tolera D:, B:, C: y redeclaraciones.

import { XMLParser } from 'fast-xml-parser';
import { t } from '../i18n/index.ts';
import { DavError } from './http.ts';

const XML_DECL = '<?xml version="1.0" encoding="utf-8"?>';

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
});

export interface PropStat {
  status: number | null;
  props: Record<string, unknown>;
}

export interface DavResponse {
  href: string;
  status: number | null; // estado a nivel de <response>, si lo hay
  propstats: PropStat[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Texto de un nodo, también cuando el nodo tiene atributos (#text). */
export function text(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (isRecord(value)) {
    const inner = value['#text'];
    if (typeof inner === 'string') return inner;
    if (typeof inner === 'number') return String(inner);
  }
  return null;
}

function textOrHref(value: unknown): string | null {
  const direct = text(value);
  if (direct !== null && direct !== '') return direct;
  if (isRecord(value)) return text(value['href']);
  return null;
}

function statusCode(value: string | null): number | null {
  if (value === null) return null;
  const match = /(\d{3})/.exec(value);
  return match === null ? null : Number(match[1]);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Lee un multistatus; lanza DavError protocol si el XML es vacío o ilegible. */
export function parseMultistatus(xml: string, url: string): DavResponse[] {
  if (typeof xml !== 'string' || xml.trim() === '') {
    throw new DavError('protocol', url, null, t('Respuesta XML vacía o ilegible del servidor (<{url}>).', { url }));
  }
  let document: unknown;
  try {
    document = parser.parse(xml);
  } catch {
    throw new DavError('protocol', url, null, t('Respuesta XML ilegible del servidor (<{url}>).', { url }));
  }
  const root = isRecord(document) ? document['multistatus'] : undefined;
  if (root === undefined) {
    throw new DavError('protocol', url, null, t('El servidor no devolvió un multistatus válido (<{url}>).', { url }));
  }
  if (root === null || root === '') return []; // multistatus vacío: ninguna respuesta
  if (!isRecord(root)) {
    throw new DavError('protocol', url, null, t('El servidor no devolvió un multistatus válido (<{url}>).', { url }));
  }
  return asArray(root['response']).filter(isRecord).map((node) => ({
    href: text(node['href']) ?? '',
    status: statusCode(text(node['status'])),
    propstats: asArray(node['propstat']).filter(isRecord).map((propstat) => ({
      status: statusCode(text(propstat['status'])),
      props: isRecord(propstat['prop']) ? propstat['prop'] : {},
    })),
  }));
}

/** Resuelve un href relativo contra la URL base conservando la codificación tal cual. */
export function resolveHref(href: string, base: string): string {
  try {
    return new URL(href, base).toString();
  } catch {
    throw new DavError('protocol', base, null, t('URL no válida (<{url}>).', { url: base }));
  }
}

/** Ruta y query de una URL absoluta; Zoho solo empareja la ruta en los <d:href>. */
function requestTarget(href: string): string {
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  } catch {
    return href;
  }
}

/** Extrae el valor de href de una propiedad que puede ser texto o `<href>hijo</href>`. */
export function hrefValue(value: unknown): string | null {
  return textOrHref(value);
}

export function infoPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="http://calendarserver.org/ns/"`
    + ` xmlns:a="http://apple.com/ns/ical/"><d:prop><d:resourcetype/><d:displayname/><a:calendar-color/>`
    + `<c:getctag/><d:sync-token/><d:current-user-privilege-set/></d:prop></d:propfind>`;
}

export function etagsReport(): string {
  return `${XML_DECL}<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">`
    + `<d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR">`
    + `<c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>`;
}

export function multigetReport(hrefs: string[]): string {
  const items = hrefs.map((href) => `<d:href>${escapeXml(requestTarget(href))}</d:href>`).join('');
  return `${XML_DECL}<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">`
    + `<d:prop><d:getetag/><c:calendar-data/></d:prop>${items}</c:calendar-multiget>`;
}

export function principalPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`;
}

export function homePropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">`
    + `<d:prop><c:calendar-home-set/></d:prop></d:propfind>`;
}

export function ownerPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:"><d:prop><d:owner/></d:prop></d:propfind>`;
}

export function addressSetPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">`
    + `<d:prop><c:calendar-user-address-set/></d:prop></d:propfind>`;
}

export function collectionsPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"`
    + ` xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/"><d:prop>`
    + `<d:resourcetype/><d:displayname/><a:calendar-color/><cs:getctag/><d:sync-token/>`
    + `<d:current-user-privilege-set/><c:supported-calendar-component-set/></d:prop></d:propfind>`;
}

function colorWithAlpha(color: string): string {
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(color.trim());
  if (match === null) return color;
  return `#${match[1]!.toUpperCase()}FF`;
}

export function proppatch(props: { displayName?: string; color?: string }): string {
  const parts: string[] = [];
  if (props.displayName !== undefined) {
    parts.push(`<d:displayname>${escapeXml(props.displayName)}</d:displayname>`);
  }
  if (props.color !== undefined) {
    parts.push(`<a:calendar-color>${escapeXml(colorWithAlpha(props.color))}</a:calendar-color>`);
  }
  return `${XML_DECL}<d:propertyupdate xmlns:d="DAV:" xmlns:a="http://apple.com/ns/ical/"><d:set>`
    + `<d:prop>${parts.join('')}</d:prop></d:set></d:propertyupdate>`;
}
