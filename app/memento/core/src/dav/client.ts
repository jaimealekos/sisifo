// Cliente CalDAV/WebDAV mínimo sobre una función HTTP inyectada.

import { t } from '../i18n/index.ts';
import { DavError, type HttpFn, type HttpRequest, type HttpResponse } from './http.ts';
import {
  addressSetPropfind,
  asArray,
  collectionsPropfind,
  etagsReport,
  homePropfind,
  hrefValue,
  infoPropfind,
  isRecord,
  multigetReport,
  ownerPropfind,
  parseMultistatus,
  principalPropfind,
  proppatch,
  resolveHref,
  text,
  type DavResponse,
} from './xml.ts';

const BATCH_SIZE = 50;
const WRITE_PRIVILEGES = ['write', 'write-content', 'all'];
const REDIRECT_STATUSES = [301, 302, 307, 308];
const MAX_REDIRECTS = 3;

export interface CollectionInfo {
  displayName: string | null;
  color: string | null; // '#rrggbb'
  ctag: string | null;
  readOnly: boolean;
  /** false si el recurso declara un resourcetype que no incluye calendar; sin propiedad se asume true. */
  isCalendar: boolean;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function hostWithPortOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol.toLowerCase();
  } catch {
    return '';
  }
}

function isICloudHost(hostname: string): boolean {
  return hostname === 'icloud.com' || hostname.endsWith('.icloud.com');
}

function registrableDomain(hostname: string): string {
  const labels = hostname.split('.');
  return labels.length <= 2 ? hostname : labels.slice(-2).join('.');
}

/** Authorization solo pasa al mismo host o entre subdominios de icloud.com, nunca de https a http. */
export function canForwardAuthorization(fromUrl: string, toUrl: string): boolean {
  const fromHost = hostWithPortOf(fromUrl);
  const toHost = hostWithPortOf(toUrl);
  const fromProtocol = protocolOf(fromUrl);
  const toProtocol = protocolOf(toUrl);
  if (fromHost === '' || toHost === '') return false;
  if (fromProtocol === 'https:' && toProtocol !== 'https:') return false;
  if (toProtocol !== 'http:' && toProtocol !== 'https:') return false;
  if (fromProtocol !== toProtocol && !(fromProtocol === 'http:' && toProtocol === 'https:')) return false;
  if (fromHost === toHost) return true;
  const fromName = hostnameOf(fromUrl);
  const toName = hostnameOf(toUrl);
  return isICloudHost(fromName) && isICloudHost(toName)
    && registrableDomain(fromName) === registrableDomain(toName);
}

export function classifyStatus(status: number, url: string): DavError | null {
  if (status === 401) {
    return new DavError('auth', url, 401,
      t('El servidor rechazó el usuario o la contraseña ({url}). Revísalos en Ajustes.', { url }));
  }
  if (status === 403) {
    return new DavError('forbidden', url, 403, t('Sin permiso de escritura en {url}.', { url }));
  }
  if (status === 404) {
    return new DavError('notFound', url, 404, t('Recurso no encontrado en {url}.', { url }));
  }
  if (status === 412) {
    return new DavError('conflict', url, 412, t('El evento cambió en el servidor.'));
  }
  if (status >= 500 && status <= 599) {
    return new DavError('server', url, status, t('Error del servidor ({status}) en {url}.', { status, url }));
  }
  return null;
}

function unquote(value: string | null): string | null {
  if (value === null) return null;
  let trimmed = value.trim();
  if (trimmed.startsWith('W/')) trimmed = trimmed.slice(2); // validador débil
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function normalizeColor(value: string | null): string | null {
  if (value === null) return null;
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value.trim());
  return match === null ? null : `#${match[1]!.toLowerCase()}`;
}

function collectProps(response: DavResponse): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const propstat of response.propstats) {
    if (propstat.status !== null && propstat.status >= 400) continue;
    Object.assign(props, propstat.props);
  }
  return props;
}

function hasWritePrivilege(value: unknown): boolean {
  const container = isRecord(value) ? value['privilege'] : undefined;
  return asArray(container).some(
    (privilege) => isRecord(privilege) && WRITE_PRIVILEGES.some((name) => name in privilege),
  );
}

function readOnlyOf(props: Record<string, unknown>): boolean {
  const privileges = props['current-user-privilege-set'];
  if (privileges === undefined) return false; // la propiedad falta: se asume escribible
  return !hasWritePrivilege(privileges);
}

function normalizeIcs(ics: string): string {
  return ics.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n');
}

function hasResourcetype(props: Record<string, unknown>, kind: string): boolean {
  const resourcetype = props['resourcetype'];
  return isRecord(resourcetype) && kind in resourcetype;
}

function hasResourcetypeValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (isRecord(value)) return Object.keys(value).some((key) => !key.startsWith('@_'));
  return true;
}

function supportsEvent(props: Record<string, unknown>): boolean {
  const componentSet = props['supported-calendar-component-set'];
  if (componentSet === undefined) return true; // RFC 4791 §5.2.3: sin propiedad se admite
  const comps = isRecord(componentSet) ? componentSet['comp'] : undefined;
  return asArray(comps).some((comp) => isRecord(comp) && comp['@_name'] === 'VEVENT');
}

function isNotFound(response: DavResponse): boolean {
  return response.status === 404 || response.propstats.some((propstat) => propstat.status === 404);
}

/** Direcciones `mailto:` de un `calendar-user-address-set`, sin prefijo, en minúsculas. */
function addressSetOf(value: unknown): string[] {
  if (!isRecord(value)) return [];
  const addresses: string[] = [];
  for (const entry of asArray(value['href'])) {
    const href = text(entry);
    if (href === null || !href.toLowerCase().startsWith('mailto:')) continue;
    const address = href.slice('mailto:'.length).trim().toLowerCase();
    if (address !== '') addresses.push(address);
  }
  return addresses;
}

function discoverRejection(status: number, url: string): DavError | null {
  if (status === 401 || (status >= 500 && status <= 599)) return classifyStatus(status, url);
  return null; // cualquier otro estado inesperado se trata como ausencia, no como error
}

function infoOf(props: Record<string, unknown>): CollectionInfo {
  const resourcetype = props['resourcetype'];
  return {
    displayName: text(props['displayname']),
    color: normalizeColor(text(props['calendar-color'])),
    ctag: text(props['getctag']) ?? text(props['sync-token']),
    readOnly: readOnlyOf(props),
    // Si el servidor no devuelve resourcetype o viene vacío se conserva el comportamiento anterior.
    isCalendar: !hasResourcetypeValue(resourcetype) ? true : hasResourcetype(props, 'calendar'),
  };
}

export class CalDavClient {
  readonly #http: HttpFn;
  readonly #authorization: () => Promise<string>;

  constructor(http: HttpFn, authorization: () => Promise<string>) {
    this.#http = http;
    this.#authorization = authorization;
  }

  async #request(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<{ response: HttpResponse; url: string }> {
    let currentUrl = url;
    let redirects = 0;
    for (;;) {
      const authorization = await this.#authorization();
      const request: HttpRequest = { method, url: currentUrl, headers: { ...headers, authorization } };
      if (body !== undefined) request.body = body;
      let response: HttpResponse;
      try {
        response = await this.#http(request);
      } catch (cause) {
        const host = hostOf(currentUrl);
        throw new DavError('network', currentUrl, null, t('Sin conexión con {host}.', { host }), cause);
      }
      if (!REDIRECT_STATUSES.includes(response.status)) return { response, url: currentUrl };
      if (redirects >= MAX_REDIRECTS) {
        throw new DavError('protocol', currentUrl, response.status,
          t('Demasiadas redirecciones al seguir {url}.', { url }));
      }
      const location = response.headers['location'];
      if (location === undefined || location.trim() === '') {
        throw new DavError('protocol', currentUrl, response.status,
          t('Redirección sin destino en {url}.', { url: currentUrl }));
      }
      const nextUrl = resolveHref(location.trim(), currentUrl);
      let parsed: URL;
      try {
        parsed = new URL(nextUrl);
      } catch (cause) {
        throw new DavError('protocol', currentUrl, response.status,
          t('Redirección no válida en {url}.', { url: currentUrl }), cause);
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new DavError('protocol', nextUrl, response.status,
          t('La redirección de {from} no usa http ni https ({to}).', { from: currentUrl, to: nextUrl }));
      }
      if (protocolOf(currentUrl) === 'https:' && parsed.protocol !== 'https:') {
        throw new DavError('protocol', nextUrl, response.status,
          t('La redirección de {from} baja de https a http ({to}).', { from: currentUrl, to: nextUrl }));
      }
      if (!canForwardAuthorization(currentUrl, nextUrl)) {
        throw new DavError('protocol', nextUrl, response.status,
          t('La redirección de {from} apunta a otro servidor ({host}); no se envía la contraseña.', {
            from: currentUrl,
            host: parsed.host,
          }));
      }
      redirects += 1;
      currentUrl = nextUrl;
    }
  }

  async #send(method: string, url: string, headers: Record<string, string>, body?: string): Promise<HttpResponse> {
    return (await this.#request(method, url, headers, body)).response;
  }

  #assertStatus(response: HttpResponse, url: string, allowed: number[]): void {
    if (allowed.includes(response.status)) return;
    const error = classifyStatus(response.status, url);
    if (error !== null) throw error;
    throw new DavError('protocol', url, response.status,
      t('Respuesta inesperada del servidor ({status}) en {url}.', { status: response.status, url }));
  }

  async info(collectionUrl: string): Promise<CollectionInfo> {
    const response = await this.#send('PROPFIND', collectionUrl, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, infoPropfind());
    this.#assertStatus(response, collectionUrl, [200, 207]);
    const responses = parseMultistatus(response.body, collectionUrl);
    if (responses.length === 0) {
      throw new DavError('protocol', collectionUrl, response.status,
        t('El servidor no devolvió datos del calendario (<{url}>).', { url: collectionUrl }));
    }
    return infoOf(collectProps(responses[0]!));
  }

  async listEtags(collectionUrl: string): Promise<Map<string, string>> {
    const response = await this.#send('REPORT', collectionUrl, {
      depth: '1',
      'content-type': 'application/xml; charset=utf-8',
    }, etagsReport());
    this.#assertStatus(response, collectionUrl, [200, 207]);
    const collectionHref = stripTrailingSlash(resolveHref(collectionUrl, collectionUrl));
    const etags = new Map<string, string>();
    for (const item of parseMultistatus(response.body, collectionUrl)) {
      if (item.href === '') continue;
      const href = resolveHref(item.href, collectionUrl);
      if (stripTrailingSlash(href) === collectionHref) continue; // excluye la propia colección
      const etag = unquote(text(collectProps(item)['getetag']));
      if (etag !== null) etags.set(href, etag);
    }
    return etags;
  }

  async multiget(
    collectionUrl: string,
    hrefs: string[],
  ): Promise<Array<{ href: string; etag: string; ics: string }>> {
    const items: Array<{ href: string; etag: string; ics: string }> = [];
    for (let start = 0; start < hrefs.length; start += BATCH_SIZE) {
      const batch = hrefs.slice(start, start + BATCH_SIZE);
      const response = await this.#send('REPORT', collectionUrl, {
        depth: '1',
        'content-type': 'application/xml; charset=utf-8',
      }, multigetReport(batch));
      this.#assertStatus(response, collectionUrl, [200, 207]);
      for (const item of parseMultistatus(response.body, collectionUrl)) {
        if (isNotFound(item)) continue; // único filtro de omisión
        const props = collectProps(item);
        const etag = unquote(text(props['getetag']));
        const ics = text(props['calendar-data']);
        if (item.href === '' || etag === null || ics === null) {
          const href = item.href === '' ? t('(href vacío)') : item.href;
          throw new DavError('protocol', collectionUrl, response.status,
            t('Respuesta incompleta del servidor para {href} (<{url}>).', { href, url: collectionUrl }));
        }
        items.push({ href: resolveHref(item.href, collectionUrl), etag, ics: normalizeIcs(ics) });
      }
    }
    return items;
  }

  async put(href: string, ics: string, etag: string | null, opts?: { force?: boolean }): Promise<string | null> {
    const headers: Record<string, string> = { 'content-type': 'text/calendar; charset=utf-8' };
    if (opts?.force !== true) {
      // etag '' = recurso sin ETag conocido: se escribe sin condición.
      if (etag === null) headers['if-none-match'] = '*';
      else if (etag !== '') headers['if-match'] = `"${etag}"`;
    }
    const response = await this.#send('PUT', href, headers, ics);
    this.#assertStatus(response, href, [200, 201, 204]);
    return unquote(response.headers['etag'] ?? null);
  }

  async remove(href: string, etag: string | null): Promise<void> {
    const headers: Record<string, string> = {};
    // etag '' = recurso sin ETag conocido: se borra sin condición.
    if (etag !== null && etag !== '') headers['if-match'] = `"${etag}"`;
    const response = await this.#send('DELETE', href, headers);
    if (response.status === 404) return; // ya no está: el objetivo se cumple
    this.#assertStatus(response, href, [200, 201, 202, 204]);
  }

  async setProperties(collectionUrl: string, props: { displayName?: string; color?: string }): Promise<boolean> {
    const response = await this.#send('PROPPATCH', collectionUrl, {
      'content-type': 'application/xml; charset=utf-8',
    }, proppatch(props));
    if (response.status === 403) return false;
    this.#assertStatus(response, collectionUrl, [200, 207]);
    const responses = parseMultistatus(response.body, collectionUrl);
    if (responses.length === 0) return false;
    const item = responses[0]!;
    if (item.status === 403 || item.propstats.some((propstat) => propstat.status === 403)) return false;
    return item.propstats.some(
      (propstat) => propstat.status !== null && propstat.status >= 200 && propstat.status < 300,
    );
  }

  async ownerAddresses(collectionUrl: string): Promise<string[]> {
    const ownerHref = await this.#ownerHref(collectionUrl);
    if (ownerHref === null) return [];
    const ownerUrl = resolveHref(ownerHref, collectionUrl);
    if (!canForwardAuthorization(collectionUrl, ownerUrl)) return [];
    const response = await this.#send('PROPFIND', ownerUrl, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, addressSetPropfind());
    if (!this.#ownerDataAvailable(response, ownerUrl)) return [];
    const addresses = new Set<string>();
    for (const item of parseMultistatus(response.body, ownerUrl)) {
      for (const address of addressSetOf(collectProps(item)['calendar-user-address-set'])) {
        addresses.add(address);
      }
    }
    return [...addresses];
  }

  async #ownerHref(collectionUrl: string): Promise<string | null> {
    const response = await this.#send('PROPFIND', collectionUrl, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, ownerPropfind());
    if (!this.#ownerDataAvailable(response, collectionUrl)) return null;
    for (const item of parseMultistatus(response.body, collectionUrl)) {
      const owner = hrefValue(collectProps(item)['owner']);
      if (owner !== null) return owner;
    }
    return null;
  }

  /** 200/207 hay dato; 403/404/405 «sin dato»; 401 y 5xx lanzan como el resto del cliente. */
  #ownerDataAvailable(response: HttpResponse, url: string): boolean {
    if (response.status === 200 || response.status === 207) return true;
    if (response.status === 403 || response.status === 404 || response.status === 405) return false;
    const error = classifyStatus(response.status, url);
    if (error !== null) throw error;
    throw new DavError('protocol', url, response.status,
      t('Respuesta inesperada del servidor ({status}) en {url}.', { status: response.status, url }));
  }

  async discover(serverUrl: string): Promise<Array<{ url: string } & CollectionInfo>> {
    const principalUrl = await this.#discoverPrincipal(serverUrl);
    if (principalUrl === null) return [];
    const homeUrl = await this.#discoverHome(principalUrl);
    if (homeUrl === null) return [];
    return this.#discoverCollections(homeUrl);
  }

  async #discoverPrincipal(serverUrl: string): Promise<string | null> {
    const candidates = [serverUrl];
    try {
      candidates.push(new URL('/.well-known/caldav', serverUrl).toString());
    } catch {
      // serverUrl inválida: solo se prueba tal cual
    }
    for (const candidate of candidates) {
      const found = await this.#propfindHref(candidate, principalPropfind(), 'current-user-principal');
      if (found !== null) {
        const principalUrl = resolveHref(found.value, found.baseUrl);
        this.#assertSameDiscoveryHost(found.baseUrl, principalUrl, t('El principal'));
        return principalUrl;
      }
    }
    return null;
  }

  async #discoverHome(principalUrl: string): Promise<string | null> {
    const found = await this.#propfindHref(principalUrl, homePropfind(), 'calendar-home-set');
    if (found === null) return null;
    const homeUrl = resolveHref(found.value, found.baseUrl);
    this.#assertSameDiscoveryHost(found.baseUrl, homeUrl, t('La carpeta de calendarios'));
    return homeUrl;
  }

  #assertSameDiscoveryHost(fromUrl: string, toUrl: string, what: string): void {
    if (canForwardAuthorization(fromUrl, toUrl)) return;
    const reason = protocolOf(fromUrl) === 'https:' && protocolOf(toUrl) !== 'https:'
      ? t('baja de https a http')
      : t('está en otro servidor');
    throw new DavError('protocol', toUrl, null,
      t('{what} de {from} {reason} ({host}); no se envía la contraseña.', {
        what,
        from: fromUrl,
        reason,
        host: hostOf(toUrl),
      }));
  }

  async #discoverCollections(homeUrl: string): Promise<Array<{ url: string } & CollectionInfo>> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', homeUrl, {
      depth: '1',
      'content-type': 'application/xml; charset=utf-8',
    }, collectionsPropfind());
    if (response.status !== 200 && response.status !== 207) {
      const rejection = discoverRejection(response.status, finalUrl);
      if (rejection !== null) throw rejection;
      return [];
    }
    let responses: DavResponse[];
    try {
      responses = parseMultistatus(response.body, finalUrl);
    } catch (error) {
      if (error instanceof DavError && error.kind === 'protocol') return [];
      throw error;
    }
    const calendars: Array<{ url: string } & CollectionInfo> = [];
    for (const item of responses) {
      if (item.href === '') continue;
      const props = collectProps(item);
      if (!hasResourcetype(props, 'calendar') || !supportsEvent(props)) continue;
      const calendarUrl = resolveHref(item.href, finalUrl);
      if (!canForwardAuthorization(finalUrl, calendarUrl)) {
        throw new DavError('protocol', calendarUrl, null,
          t('El calendario de {url} está en otro servidor ({host}); no se envía la contraseña.', {
            url: finalUrl,
            host: hostOf(calendarUrl),
          }));
      }
      calendars.push({ url: calendarUrl, ...infoOf(props) });
    }
    return calendars;
  }

  async #propfindHref(
    url: string,
    body: string,
    propName: string,
  ): Promise<{ value: string; baseUrl: string } | null> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', url, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, body);
    if (response.status !== 200 && response.status !== 207) {
      const rejection = discoverRejection(response.status, finalUrl);
      if (rejection !== null) throw rejection;
      return null;
    }
    let responses: DavResponse[];
    try {
      responses = parseMultistatus(response.body, finalUrl);
    } catch (error) {
      if (error instanceof DavError && error.kind === 'protocol') return null;
      throw error;
    }
    for (const item of responses) {
      const value = hrefValue(collectProps(item)[propName]);
      if (value !== null) return { value, baseUrl: finalUrl };
    }
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
