// Cliente CardDAV mínimo sobre una función HTTP inyectada.

import { SourceError, type HttpFn, type HttpRequest, type HttpResponse } from '../source.ts';
import {
  asArray,
  collectionsPropfind,
  discoveryPropfind,
  etagsPropfind,
  homePropfind,
  hrefValue,
  hrefValues,
  isRecord,
  multigetReport,
  parseMultistatus,
  requestTarget,
  resolveHref,
  text,
  type DavResponse,
} from './xml.ts';
import { t } from '../i18n/index.ts';

const BATCH_SIZE = 50;
const WRITE_PRIVILEGES = ['write', 'write-content', 'all'];
const REDIRECT_STATUSES = [301, 302, 307, 308];
const MAX_REDIRECTS = 3;

export interface BookInfo {
  url: string;
  name: string;
  readOnly: boolean;
}

export interface MultigetItem {
  href: string;
  etag: string | null;
  card: string;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Host con puerto en minúsculas; '' si la URL no se puede analizar. */
export function hostOf(url: string): string {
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

/** Quita usuario y contraseña de una URL para no enviarlos ni mostrarlos. */
export function stripCredentials(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.username === '' && parsed.password === '') return url;
    parsed.username = '';
    parsed.password = '';
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Rechaza una URL de servidor inservible sin repetirla: puede llevar la contraseña. */
function assertServerUrl(url: string): void {
  const protocol = protocolOf(url);
  if (protocol === 'http:' || protocol === 'https:') return;
  throw new SourceError(
    'protocol',
    t('La URL del servidor no es válida. Escríbela en Ajustes como https://servidor/ruta.'),
  );
}

function resolveUrl(href: string, base: string): string {
  return stripCredentials(resolveHref(href, base));
}

function normalizeCard(card: string): string {
  const unified = card.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmed = unified.replace(/\n+$/, '');
  if (trimmed === '') return '';
  return `${trimmed}\n`.replace(/\n/g, '\r\n');
}

function isICloudHost(hostname: string): boolean {
  return hostname === 'icloud.com' || hostname.endsWith('.icloud.com');
}

function registrableDomain(hostname: string): string {
  const labels = hostname.split('.');
  return labels.length <= 2 ? hostname : labels.slice(-2).join('.');
}

export function canForwardAuthorization(fromUrl: string, toUrl: string): boolean {
  const fromHost = hostOf(fromUrl);
  const toHost = hostOf(toUrl);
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

function headerOf(headers: Record<string, string>, name: string): string | null {
  if (headers[name] !== undefined) return headers[name]!;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}

function retryAfterMsOf(headers: Record<string, string>): number | null {
  const raw = headerOf(headers, 'retry-after');
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

function classifyStatus(status: number, url: string, headers: Record<string, string>): SourceError | null {
  if (status === 401) {
    return new SourceError('auth', t('El servidor rechazó el usuario o la contraseña ({url}). Revísalos en Ajustes.', { url }), 401);
  }
  if (status === 403) {
    return new SourceError('forbidden', t('Sin permiso para acceder a {url}. Revisa los permisos de la cuenta.', { url }), 403);
  }
  if (status === 404) {
    return new SourceError('notFound', t('Recurso no encontrado en {url}.', { url }), 404);
  }
  if (status === 409 || status === 412) {
    return new SourceError('conflict', t('El contacto cambió en el servidor ({url}). Recarga e inténtalo de nuevo.', { url }), status);
  }
  if (status === 429) {
    const retryAfterMs = retryAfterMsOf(headers);
    return new SourceError('rateLimit', t('Demasiadas peticiones al servidor ({url}). Espera antes de reintentar.', { url }), 429, retryAfterMs);
  }
  if (status >= 500 && status <= 599) {
    return new SourceError('server', t('Error del servidor ({status}) en {url}. Inténtalo más tarde.', { status, url }), status);
  }
  return null;
}

function errorWithStatus(
  status: number,
  url: string,
  headers: Record<string, string>,
  message: string,
): SourceError {
  const base = classifyStatus(status, url, headers);
  return new SourceError(base?.kind ?? 'protocol', message, status, base?.retryAfterMs ?? null);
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

function collectProps(response: DavResponse): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const propstat of response.propstats) {
    if (propstat.status !== null && propstat.status >= 400) continue;
    Object.assign(props, propstat.props);
  }
  return props;
}

function isSuccess(status: number | null): boolean {
  return status !== null && status >= 200 && status < 300;
}

function hasSuccess(response: DavResponse): boolean {
  return response.propstats.some((propstat) => isSuccess(propstat.status));
}

/** Primer estado de error de una respuesta que no sea 404, del elemento o de sus propiedades. */
function failedStatusOf(response: DavResponse): number | null {
  const statuses = [response.status, ...response.propstats.map((propstat) => propstat.status)];
  return statuses.find((status) => status !== null && status !== 404 && !isSuccess(status)) ?? null;
}

/** El elemento ya no existe: 404 en él o en todas sus propiedades. */
function isNotFound(response: DavResponse): boolean {
  if (response.status === 404) return true;
  return response.propstats.length > 0 && response.propstats.every((propstat) => propstat.status === 404);
}

/** Clave para comparar hrefs aunque el servidor los codifique de otra forma. */
function hrefKey(url: string): string {
  const target = requestTarget(url);
  try {
    return decodeURIComponent(target);
  } catch {
    return target; // un '%' suelto: se compara tal cual
  }
}

function hasResourcetype(props: Record<string, unknown>, kind: string): boolean {
  const resourcetype = props['resourcetype'];
  return isRecord(resourcetype) && kind in resourcetype;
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

function displayNameOf(props: Record<string, unknown>): string {
  const raw = text(props['displayname']);
  return raw !== null && raw.trim() !== '' ? raw.trim() : 'Contactos';
}

interface ProbeResult {
  book: BookInfo | null;
  principal: string | null;
  baseUrl: string;
  /** 403 o 404 del sondeo: es el error a mostrar si no se encuentra nada más. */
  failure: SourceError | null;
}

export class CardDavClient {
  readonly #http: HttpFn;
  readonly #authorization: () => Promise<string>;

  constructor(http: HttpFn, authorization: () => Promise<string>) {
    this.#http = http;
    this.#authorization = authorization;
  }

  async #authorizationHeader(): Promise<string> {
    try {
      return await this.#authorization();
    } catch (error) {
      if (error instanceof SourceError) throw error;
      // El mensaje original no se copia: puede llevar la contraseña o el token.
      throw new SourceError('network',
        t('No se pudo obtener la autorización del servidor. Comprueba la conexión e inténtalo de nuevo.'));
    }
  }

  async #request(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<{ response: HttpResponse; url: string }> {
    let currentUrl = stripCredentials(url);
    let redirects = 0;
    for (;;) {
      const authorization = await this.#authorizationHeader();
      const request: HttpRequest = { method, url: currentUrl, headers: { ...headers, authorization } };
      if (body !== undefined) request.body = body;
      let response: HttpResponse;
      try {
        response = await this.#http(request);
      } catch {
        throw new SourceError('network', t('Sin conexión con {host}. Revisa la conexión e inténtalo de nuevo.', { host: hostOf(currentUrl) }));
      }
      if (!REDIRECT_STATUSES.includes(response.status)) return { response, url: currentUrl };
      if (redirects >= MAX_REDIRECTS) {
        throw new SourceError('protocol', t('Demasiadas redirecciones al seguir {currentUrl}.', { currentUrl }), response.status);
      }
      const location = headerOf(response.headers, 'location');
      if (location === null || location.trim() === '') {
        throw new SourceError('protocol', t('Redirección sin destino en {currentUrl}.', { currentUrl }), response.status);
      }
      const nextUrl = resolveUrl(location.trim(), currentUrl);
      const parsed = new URL(nextUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new SourceError('protocol', t('La redirección de {currentUrl} no usa http ni https ({nextUrl}).', { currentUrl, nextUrl }), response.status);
      }
      if (protocolOf(currentUrl) === 'https:' && parsed.protocol !== 'https:') {
        throw new SourceError('protocol', t('La redirección de {currentUrl} baja de https a http ({nextUrl}).', { currentUrl, nextUrl }), response.status);
      }
      if (!canForwardAuthorization(currentUrl, nextUrl)) {
        throw new SourceError(
          'protocol',
          t('La redirección de {currentUrl} apunta a otro servidor ({host}); no se envía la contraseña.', { currentUrl, host: parsed.host }),
          response.status,
        );
      }
      redirects += 1;
      currentUrl = nextUrl;
    }
  }

  #assertStatus(response: HttpResponse, url: string, allowed: number[]): void {
    if (allowed.includes(response.status)) return;
    const error = classifyStatus(response.status, url, response.headers);
    if (error !== null) throw error;
    throw new SourceError('protocol', t('Respuesta inesperada del servidor ({status}) en {url}.', { status: response.status, url }), response.status);
  }

  #assertForward(fromUrl: string, toUrl: string, what: string): void {
    if (canForwardAuthorization(fromUrl, toUrl)) return;
    const reason = protocolOf(fromUrl) === 'https:' && protocolOf(toUrl) !== 'https:'
      ? t('baja de https a http')
      : t('está en otro servidor');
    throw new SourceError(
      'protocol',
      t('{what} de {fromUrl} {reason} ({host}); no se envía la contraseña.', { what, fromUrl, reason, host: hostOf(toUrl) }),
    );
  }

  async discover(serverUrl: string): Promise<BookInfo[]> {
    assertServerUrl(serverUrl);
    const initial = await this.#probe(serverUrl);
    if (initial.book !== null) return [initial.book];
    let principal = initial.principal;
    if (principal === null) {
      let wellKnown: string | null = null;
      try {
        wellKnown = new URL('/.well-known/carddav', initial.baseUrl).toString();
      } catch {
        wellKnown = null;
      }
      if (wellKnown !== null && wellKnown !== initial.baseUrl) {
        const second = await this.#probe(wellKnown);
        if (second.book !== null) return [second.book];
        principal = second.principal;
      }
    }
    if (principal === null) {
      if (initial.failure !== null) throw initial.failure;
      throw new SourceError(
        'protocol',
        t('No se encontró el principal de CardDAV en {baseUrl}. Revisa la URL del servidor y las credenciales.', { baseUrl: initial.baseUrl }),
      );
    }
    const homes = await this.#probeHome(principal);
    if (homes.length === 0) {
      throw new SourceError(
        'protocol',
        t('El servidor no indicó la carpeta de libretas de {principal}.', { principal }),
      );
    }
    const books: BookInfo[] = [];
    for (const home of homes) {
      books.push(...await this.#probeCollections(home));
    }
    return books;
  }

  async #probe(url: string): Promise<ProbeResult> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', url, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, discoveryPropfind());
    const noPrincipal: ProbeResult = { book: null, principal: null, baseUrl: finalUrl, failure: null };
    if (response.status === 200) {
      let responses: DavResponse[];
      try {
        responses = parseMultistatus(response.body, finalUrl);
      } catch {
        return noPrincipal;
      }
      return this.#probeResponses(responses, finalUrl);
    }
    if (response.status !== 207) {
      if ([403, 404].includes(response.status)) {
        return { ...noPrincipal, failure: classifyStatus(response.status, finalUrl, response.headers) };
      }
      if ([400, 405, 501].includes(response.status)) return noPrincipal;
      this.#assertStatus(response, finalUrl, [200, 207]);
    }
    const responses = parseMultistatus(response.body, finalUrl);
    return this.#probeResponses(responses, finalUrl);
  }

  #probeResponses(responses: DavResponse[], finalUrl: string): ProbeResult {
    if (responses.length === 0) {
      throw new SourceError('protocol', t('El servidor no devolvió datos del recurso ({finalUrl}).', { finalUrl }));
    }
    let book: BookInfo | null = null;
    let principal: string | null = null;
    for (const item of responses) {
      if (item.status !== null && item.status >= 400) continue;
      const props = collectProps(item);
      const href = resolveUrl(item.href, finalUrl);
      if (hasResourcetype(props, 'addressbook')) {
        this.#assertForward(finalUrl, href, t('La libreta'));
        book = {
          url: href,
          name: displayNameOf(props),
          readOnly: readOnlyOf(props),
        };
      }
      const principalHref = hrefValue(props['current-user-principal']);
      if (principalHref !== null && principalHref.trim() !== '') {
        const principalUrl = resolveUrl(principalHref.trim(), finalUrl);
        this.#assertForward(finalUrl, principalUrl, t('El principal'));
        principal = principalUrl;
      }
    }
    return { book, principal, baseUrl: finalUrl, failure: null };
  }

  async #probeHome(principalUrl: string): Promise<string[]> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', principalUrl, {
      depth: '0',
      'content-type': 'application/xml; charset=utf-8',
    }, homePropfind());
    if (response.status !== 200 && response.status !== 207) {
      if (response.status === 404 || response.status === 405) {
        throw new SourceError(
          'notFound',
          t('El principal de CardDAV no existe ({finalUrl}). Revisa la URL del servidor.', { finalUrl }),
          response.status,
        );
      }
      this.#assertStatus(response, finalUrl, [200, 207]);
    }
    const responses = parseMultistatus(response.body, finalUrl);
    if (responses.length === 0) {
      throw new SourceError('protocol', t('El servidor no devolvió la carpeta de libretas ({finalUrl}).', { finalUrl }), response.status);
    }
    const homes: string[] = [];
    for (const item of responses) {
      if (item.status !== null && item.status >= 400) {
        throw errorWithStatus(
          item.status,
          finalUrl,
          response.headers,
          t('El servidor devolvió un error ({status}) al consultar el principal ({finalUrl}).', { status: item.status, finalUrl }),
        );
      }
      for (const homeHref of hrefValues(collectProps(item)['addressbook-home-set'])) {
        const homeUrl = resolveUrl(homeHref, finalUrl);
        this.#assertForward(finalUrl, homeUrl, t('La carpeta de libretas'));
        if (!homes.includes(homeUrl)) homes.push(homeUrl);
      }
    }
    return homes;
  }

  async #probeCollections(homeUrl: string): Promise<BookInfo[]> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', homeUrl, {
      depth: '1',
      'content-type': 'application/xml; charset=utf-8',
    }, collectionsPropfind());
    this.#assertStatus(response, finalUrl, [200, 207]);
    const responses = parseMultistatus(response.body, finalUrl);
    if (responses.length === 0) {
      throw new SourceError('protocol', t('El servidor no devolvió las libretas ({finalUrl}).', { finalUrl }), response.status);
    }
    const books: BookInfo[] = [];
    for (const item of responses) {
      const itemHref = resolveUrl(item.href, finalUrl);
      const failed = item.status === 404 ? item.status : failedStatusOf(item);
      if (failed !== null) {
        throw errorWithStatus(
          failed,
          finalUrl,
          response.headers,
          t('El servidor devolvió un error ({failed}) al listar la libreta {itemHref}; la lista estaría incompleta.', { failed, itemHref }),
        );
      }
      if (!hasSuccess(item)) {
        throw new SourceError('protocol', t('Respuesta incompleta del servidor para {itemHref} ({finalUrl}).', { itemHref, finalUrl }), response.status);
      }
      const props = collectProps(item);
      if (!hasResourcetype(props, 'addressbook')) continue;
      const bookUrl = resolveUrl(item.href, finalUrl);
      this.#assertForward(finalUrl, bookUrl, t('La libreta'));
      books.push({
        url: bookUrl,
        name: displayNameOf(props),
        readOnly: readOnlyOf(props),
      });
    }
    return books;
  }

  async listEtags(bookUrl: string): Promise<Map<string, string | null>> {
    const { response, url: finalUrl } = await this.#request('PROPFIND', bookUrl, {
      depth: '1',
      'content-type': 'application/xml; charset=utf-8',
    }, etagsPropfind());
    this.#assertStatus(response, finalUrl, [200, 207]);
    const responses = parseMultistatus(response.body, finalUrl);
    if (responses.length === 0) {
      throw new SourceError('protocol', t('El servidor no devolvió las tarjetas de la libreta ({finalUrl}).', { finalUrl }), response.status);
    }
    const collectionHref = stripTrailingSlash(resolveUrl(bookUrl, finalUrl));
    const versions = new Map<string, string | null>();
    for (const item of responses) {
      const href = resolveUrl(item.href, finalUrl);
      const isBook = stripTrailingSlash(href) === collectionHref; // la propia colección no es una tarjeta
      const failed = isBook && item.status === 404 ? item.status : failedStatusOf(item);
      if (failed !== null) {
        throw errorWithStatus(
          failed,
          finalUrl,
          response.headers,
          t('El servidor devolvió un error ({failed}) al listar {href}; la lista estaría incompleta.', { failed, href }),
        );
      }
      if (isBook || isNotFound(item)) continue;
      if (!hasSuccess(item)) {
        throw new SourceError('protocol', t('Respuesta incompleta del servidor para {href} ({finalUrl}).', { href, finalUrl }), response.status);
      }
      const props = collectProps(item);
      if (hasResourcetype(props, 'collection') || hasResourcetype(props, 'addressbook')) continue;
      if (href.endsWith('/')) continue; // subcolección indicada por la barra final
      versions.set(href, unquote(text(props['getetag'])));
    }
    return versions;
  }

  async multiget(bookUrl: string, hrefs: string[]): Promise<MultigetItem[]> {
    const items: MultigetItem[] = [];
    for (let start = 0; start < hrefs.length; start += BATCH_SIZE) {
      const batch = hrefs.slice(start, start + BATCH_SIZE);
      const { response, url: finalUrl } = await this.#request('REPORT', bookUrl, {
        depth: '1',
        'content-type': 'application/xml; charset=utf-8',
      }, multigetReport(batch));
      this.#assertStatus(response, finalUrl, [200, 207]);
      items.push(...this.#readBatch(batch, response, finalUrl));
    }
    return items;
  }

  /** Tarjetas de un lote; lanza si alguna pedida falla o no tiene respuesta. */
  #readBatch(batch: string[], response: HttpResponse, finalUrl: string): MultigetItem[] {
    const pending = new Map(batch.map((href) => [hrefKey(href), href]));
    const items: MultigetItem[] = [];
    for (const item of parseMultistatus(response.body, finalUrl)) {
      const cardUrl = resolveUrl(item.href, finalUrl);
      const failed = failedStatusOf(item);
      if (failed !== null) {
        throw errorWithStatus(
          failed,
          finalUrl,
          response.headers,
          t('No se pudo leer la tarjeta {cardUrl}: el servidor respondió {failed}. Vuelve a sincronizar más tarde.', { cardUrl, failed }),
        );
      }
      const key = hrefKey(cardUrl);
      const href = pending.get(key);
      if (href === undefined) continue; // no pedida
      pending.delete(key);
      if (isNotFound(item)) continue;
      if (!hasSuccess(item)) {
        throw new SourceError('protocol', t('Respuesta incompleta del servidor para {cardUrl}.', { cardUrl }), response.status);
      }
      const props = collectProps(item);
      const card = text(props['address-data']);
      if (card === null) {
        console.warn(`No se pudo leer la tarjeta ${cardUrl}: falta address-data.`);
        continue;
      }
      items.push({ href, etag: unquote(text(props['getetag'])), card: normalizeCard(card) });
    }
    if (pending.size > 0) {
      throw new SourceError(
        'protocol',
        t('El servidor no respondió por {list}. Vuelve a sincronizar más tarde.', { list: [...pending.values()].join(', ') }),
        response.status,
      );
    }
    return items;
  }

  async put(
    href: string,
    card: string,
    opts: { create: boolean; etag: string | null; force?: boolean },
  ): Promise<string | null> {
    const headers: Record<string, string> = { 'content-type': 'text/vcard; charset=utf-8' };
    if (opts.create) {
      headers['if-none-match'] = '*';
    } else if (opts.force !== true) {
      headers['if-match'] = opts.etag === null ? '*' : `"${opts.etag}"`;
    }
    const { response, url: finalUrl } = await this.#request('PUT', href, headers, card);
    this.#assertStatus(response, finalUrl, [200, 201, 204]);
    return unquote(headerOf(response.headers, 'etag'));
  }

  async getCard(href: string): Promise<{ card: string; etag: string | null }> {
    const { response, url: finalUrl } = await this.#request('GET', href, { accept: 'text/vcard' });
    this.#assertStatus(response, finalUrl, [200]);
    return { card: normalizeCard(response.body), etag: unquote(headerOf(response.headers, 'etag')) };
  }

  async remove(href: string, version: string | null): Promise<void> {
    const headers: Record<string, string> = {};
    if (version !== null) headers['if-match'] = `"${version}"`;
    const { response, url: finalUrl } = await this.#request('DELETE', href, headers);
    if (response.status === 404) return; // ya no está: el objetivo se cumple
    this.#assertStatus(response, finalUrl, [200, 201, 202, 204]);
  }
}
