// Construcción de peticiones XML y lectura de multistatus CardDAV.

import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { SourceError } from '../source.ts';
import { t } from '../i18n/index.ts';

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

/** Extrae todos los `<href>` de una propiedad que puede tener uno o varios. */
export function hrefValues(value: unknown): string[] {
  const values: string[] = [];
  for (const entry of asArray(value)) {
    const direct = text(entry);
    if (direct !== null) {
      if (direct.trim() !== '') values.push(direct.trim());
      continue;
    }
    if (!isRecord(entry)) continue;
    for (const node of asArray(entry['href'])) {
      const href = text(node);
      if (href !== null && href.trim() !== '') values.push(href.trim());
    }
  }
  return values;
}

/** Extrae el primer href de una propiedad que puede ser texto o `<href>hijo</href>`. */
export function hrefValue(value: unknown): string | null {
  return hrefValues(value)[0] ?? null;
}

function statusCode(value: string | null): number | null {
  if (value === null) return null;
  const match = /(\d{3})/.exec(value);
  return match === null ? null : Number(match[1]);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Lee un multistatus; lanza SourceError protocol si el XML no tiene la forma esperada. */
export function parseMultistatus(xml: string, url: string): DavResponse[] {
  if (typeof xml !== 'string' || xml.trim() === '') {
    throw new SourceError('protocol', t('Respuesta XML vacía o ilegible del servidor ({url}).', { url }));
  }
  if (XMLValidator.validate(xml) !== true) {
    throw new SourceError('protocol', t('Respuesta XML ilegible del servidor ({url}).', { url }));
  }
  const document: unknown = parser.parse(xml);
  const root = isRecord(document) ? document['multistatus'] : undefined;
  if (root === undefined) {
    throw new SourceError('protocol', t('El servidor no devolvió un multistatus válido ({url}).', { url }));
  }
  if (root === null || root === '') return []; // multistatus vacío: ninguna respuesta
  if (!isRecord(root)) {
    throw new SourceError('protocol', t('El servidor no devolvió un multistatus válido ({url}).', { url }));
  }
  return asArray(root['response']).map((node) => readResponse(node, url));
}

function readResponse(node: unknown, url: string): DavResponse {
  const href = isRecord(node) ? text(node['href']) : null; // null también si hay varios
  if (!isRecord(node) || href === null || href.trim() === '') {
    throw new SourceError('protocol', t('Respuesta del servidor sin un único href ({url}).', { url }));
  }
  return {
    href,
    status: statusCode(text(node['status'])),
    propstats: asArray(node['propstat']).filter(isRecord).map((propstat) => ({
      status: statusCode(text(propstat['status'])),
      props: isRecord(propstat['prop']) ? propstat['prop'] : {},
    })),
  };
}

/** Resuelve un href relativo contra la URL base. */
export function resolveHref(href: string, base: string): string {
  try {
    return new URL(href, base).toString();
  } catch {
    throw new SourceError('protocol', t('URL no válida ({base}).', { base }));
  }
}

/** Ruta y query de una URL absoluta para los `<d:href>` de multiget. */
export function requestTarget(href: string): string {
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  } catch {
    return href;
  }
}

export function discoveryPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:displayname/>`
    + `<d:current-user-privilege-set/><d:current-user-principal/></d:prop></d:propfind>`;
}

export function homePropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav">`
    + `<d:prop><c:addressbook-home-set/></d:prop></d:propfind>`;
}

export function collectionsPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><d:prop>`
    + `<d:resourcetype/><d:displayname/><d:current-user-privilege-set/></d:prop></d:propfind>`;
}

export function etagsPropfind(): string {
  return `${XML_DECL}<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:resourcetype/></d:prop></d:propfind>`;
}

export function multigetReport(hrefs: string[]): string {
  const items = hrefs.map((href) => `<d:href>${escapeXml(requestTarget(href))}</d:href>`).join('');
  return `${XML_DECL}<c:addressbook-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav">`
    + `<d:prop><d:getetag/><c:address-data/></d:prop>${items}</c:addressbook-multiget>`;
}
