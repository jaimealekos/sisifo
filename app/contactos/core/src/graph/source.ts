// Fuente de contactos contra Microsoft Graph (Outlook / Microsoft 365).

import type { ContactFields, StoredContact } from '../model.ts';
import type { ContactSource, HttpFn, HttpResponse, RemoteBook } from '../source.ts';
import { SourceError } from '../source.ts';
import { rebaseFields } from '../rebase.ts';
import {
  GRAPH_CAPABILITIES,
  contactFromGraph,
  graphCreateBody,
  graphPatchBody,
  graphStoredFields,
  validateFields,
} from './map.ts';
import { t } from '../i18n/index.ts';

const BASE = 'https://graph.microsoft.com/v1.0';
const ALLOWED_HOST = 'graph.microsoft.com';
const PREFER = 'IdType="ImmutableId"';
const PAGE_SIZE = 100;

export const GRAPH_CONTACTS_SCOPES: readonly string[] = [
  'https://graph.microsoft.com/Contacts.ReadWrite',
  'offline_access',
  'openid',
  'email',
];

function headerValue(headers: Record<string, string>, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}

function retryAfterMs(headers: Record<string, string>): number | null {
  const raw = headerValue(headers, 'retry-after');
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  const delta = date - Date.now();
  return delta > 0 ? delta : 0;
}

function httpError(response: HttpResponse): SourceError {
  const status = response.status;
  if (status === 401) {
    return new SourceError('auth', t('Microsoft ha rechazado la sesión; vuelve a conectar la cuenta.'), status);
  }
  if (status === 403) {
    return new SourceError('forbidden', t('Microsoft Graph no permite esta operación; revisa los permisos de la cuenta.'), status);
  }
  if (status === 404) {
    return new SourceError('notFound', t('El contacto o la libreta ya no existe; actualiza la lista.'), status);
  }
  if (status === 409 || status === 412) {
    return new SourceError('conflict', t('El contacto ha cambiado en Microsoft Graph; recarga y vuelve a intentarlo.'), status);
  }
  if (status === 429) {
    return new SourceError(
      'rateLimit',
      t('Demasiadas peticiones a Microsoft Graph; espera un momento y vuelve a intentarlo.'),
      status,
      retryAfterMs(response.headers),
    );
  }
  if (status >= 500) {
    return new SourceError('server', t('Microsoft Graph no está disponible ({status}); inténtalo de nuevo.', { status }), status);
  }
  const kind = status >= 400 && status < 500 ? 'protocol' : 'server';
  return new SourceError(kind, t('Microsoft Graph respondió de forma inesperada ({status}); inténtalo de nuevo.', { status }), status);
}

function parseJson(body: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new SourceError('protocol', t('Microsoft Graph devolvió una respuesta ilegible; vuelve a intentarlo.'));
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SourceError('protocol', t('Microsoft Graph devolvió una respuesta ilegible; vuelve a intentarlo.'));
  }
  return parsed as Record<string, unknown>;
}

function checkNextLink(link: unknown): string {
  if (typeof link !== 'string') {
    throw new SourceError('protocol', t('Microsoft Graph devolvió un enlace de página no válido; vuelve a intentarlo.'));
  }
  let parsed: URL;
  try {
    parsed = new URL(link);
  } catch {
    throw new SourceError('protocol', t('Microsoft Graph devolvió un enlace de página no válido; vuelve a intentarlo.'));
  }
  if (parsed.protocol !== 'https:' || parsed.host !== ALLOWED_HOST) {
    throw new SourceError('protocol', t('Microsoft Graph devolvió un enlace a otro host; por seguridad no se continúa.'));
  }
  return parsed.toString();
}

function changedError(): SourceError {
  return new SourceError('conflict', t('El contacto ha cambiado en Microsoft Graph; recarga y vuelve a intentarlo.'));
}

function collectionPath(book: RemoteBook): string {
  return book.remoteId === ''
    ? '/me/contacts'
    : `/me/contactFolders/${encodeURIComponent(book.remoteId)}/contacts`;
}

function itemPath(book: RemoteBook, remoteId: string): string {
  return `${collectionPath(book)}/${encodeURIComponent(remoteId)}`;
}

export function graphSource(http: HttpFn, authorization: () => Promise<string>): ContactSource {
  const cache = new Map<string, Map<string, Omit<StoredContact, 'bookId'>>>();

  function cachedFor(book: RemoteBook): Map<string, Omit<StoredContact, 'bookId'>> {
    let entries = cache.get(book.remoteId);
    if (entries === undefined) {
      entries = new Map();
      cache.set(book.remoteId, entries);
    }
    return entries;
  }

  function forget(book: RemoteBook, remoteId: string): void {
    cache.get(book.remoteId)?.delete(remoteId);
  }

  async function authorizationHeader(): Promise<string> {
    try {
      return await authorization();
    } catch (error) {
      if (error instanceof SourceError) throw error;
      // El mensaje original no se copia: puede llevar el token.
      throw new SourceError('network',
        t('No se pudo obtener la autorización de Microsoft; comprueba la conexión e inténtalo de nuevo.'));
    }
  }

  async function request(
    method: string,
    url: string,
    body?: string,
    allowNotFound = false,
  ): Promise<HttpResponse> {
    const headers: Record<string, string> = {
      authorization: await authorizationHeader(),
      Prefer: PREFER,
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response: HttpResponse;
    try {
      response = await http({ method, url, headers, ...(body === undefined ? {} : { body }) });
    } catch {
      throw new SourceError('network', t('Sin conexión con Microsoft Graph; comprueba la conexión e inténtalo de nuevo.'));
    }
    if (allowNotFound && response.status === 404) return response;
    if (response.status < 200 || response.status >= 300) throw httpError(response);
    return response;
  }

  async function listContacts(book: RemoteBook): Promise<Array<Omit<StoredContact, 'bookId'>>> {
    const contacts: Array<Omit<StoredContact, 'bookId'>> = [];
    let url = `${BASE}${collectionPath(book)}?$top=${PAGE_SIZE}`;
    for (;;) {
      const response = await request('GET', url);
      const data = parseJson(response.body);
      const items = data['value'];
      if (!Array.isArray(items)) {
        throw new SourceError('protocol', t('Microsoft Graph devolvió una lista de contactos incompleta; vuelve a intentarlo.'));
      }
      for (const item of items) {
        contacts.push(contactFromGraph(item, JSON.stringify(item)));
      }
      const next = data['@odata.nextLink'];
      if (next === undefined || next === null || next === '') break;
      url = checkNextLink(next);
    }
    return contacts;
  }

  return {
    async listBooks(): Promise<RemoteBook[]> {
      const books: RemoteBook[] = [
        { remoteId: '', name: 'Contactos', capabilities: GRAPH_CAPABILITIES },
      ];
      let url = `${BASE}/me/contactFolders`;
      for (;;) {
        const response = await request('GET', url);
        const data = parseJson(response.body);
        const items = data['value'];
        if (!Array.isArray(items)) {
          throw new SourceError('protocol', t('Microsoft Graph devolvió una lista de libretas incompleta; vuelve a intentarlo.'));
        }
        for (const item of items) {
          if (typeof item !== 'object' || item === null || Array.isArray(item)) {
            throw new SourceError('protocol', t('Microsoft Graph devolvió una libreta ilegible; vuelve a intentarlo.'));
          }
          const record = item as Record<string, unknown>;
          const id = typeof record['id'] === 'string' ? record['id'] : '';
          if (id === '') {
            throw new SourceError('protocol', t('Microsoft Graph devolvió una libreta sin identificador; vuelve a intentarlo.'));
          }
          const displayName = typeof record['displayName'] === 'string' ? record['displayName'] : '';
          books.push({
            remoteId: id,
            name: displayName === '' ? 'Contactos' : displayName,
            capabilities: GRAPH_CAPABILITIES,
          });
        }
        const next = data['@odata.nextLink'];
        if (next === undefined || next === null || next === '') break;
        url = checkNextLink(next);
      }
      return books;
    },

    async listVersions(book: RemoteBook): Promise<Map<string, string | null>> {
      const listed = await listContacts(book);
      const entries = new Map<string, Omit<StoredContact, 'bookId'>>();
      const versions = new Map<string, string | null>();
      for (const contact of listed) {
        entries.set(contact.remoteId, contact);
        versions.set(contact.remoteId, contact.version);
      }
      cache.set(book.remoteId, entries);
      return versions;
    },

    async fetch(book: RemoteBook, remoteIds: string[]): Promise<Array<Omit<StoredContact, 'bookId'>>> {
      const result: Array<Omit<StoredContact, 'bookId'>> = [];
      for (const remoteId of remoteIds) {
        const cached = cache.get(book.remoteId)?.get(remoteId);
        if (cached !== undefined) {
          result.push(cached);
          continue;
        }
        const response = await request('GET', `${BASE}${itemPath(book, remoteId)}`, undefined, true);
        if (response.status === 404) continue; // ya no existe: lo único que se puede omitir
        const contact = contactFromGraph(parseJson(response.body), response.body);
        cachedFor(book).set(contact.remoteId, contact);
        result.push(contact);
      }
      return result;
    },

    async create(book: RemoteBook, fields: ContactFields): Promise<Omit<StoredContact, 'bookId'>> {
      validateFields(fields);
      const response = await request(
        'POST',
        `${BASE}${collectionPath(book)}`,
        JSON.stringify(graphCreateBody(fields)),
      );
      const contact = contactFromGraph(parseJson(response.body), response.body);
      cachedFor(book).set(contact.remoteId, contact);
      return contact;
    },

    storedFields(_book: RemoteBook, fields: ContactFields): ContactFields {
      return graphStoredFields(fields);
    },

    async update(
      book: RemoteBook,
      current: Omit<StoredContact, 'bookId'>,
      fields: ContactFields,
      opts?: { force?: boolean },
    ): Promise<Omit<StoredContact, 'bookId'>> {
      validateFields(fields);
      const url = `${BASE}${itemPath(book, current.remoteId)}`;
      let getResponse: HttpResponse;
      try {
        getResponse = await request('GET', url);
      } catch (error) {
        if (error instanceof SourceError && error.kind === 'conflict') {
          forget(book, current.remoteId);
        }
        throw error;
      }
      const server = contactFromGraph(parseJson(getResponse.body), getResponse.body);
      if (opts?.force !== true && server.version !== current.version) {
        forget(book, current.remoteId);
        throw changedError();
      }
      // Sin force se parte de lo que se leyó en su día; con force, de lo recién releído.
      const latest = opts?.force === true ? server : contactFromGraph(parseJson(current.raw), current.raw);
      const target = rebaseFields(current.fields, fields, latest.fields).fields;
      const patch = graphPatchBody(latest.fields, target, latest.raw);
      if (Object.keys(patch).length === 0) {
        cachedFor(book).set(server.remoteId, server);
        return server;
      }
      let response: HttpResponse;
      try {
        response = await request('PATCH', url, JSON.stringify(patch));
      } catch (error) {
        if (error instanceof SourceError && error.kind === 'conflict') {
          forget(book, current.remoteId);
        }
        throw error;
      }
      const updated = contactFromGraph(parseJson(response.body), response.body);
      cachedFor(book).set(updated.remoteId, updated);
      return updated;
    },

    async remove(book: RemoteBook, remoteId: string, version: string | null): Promise<void> {
      const url = `${BASE}${itemPath(book, remoteId)}`;
      if (version !== null) { // DELETE no admite changeKey: se relee y se compara
        const response = await request('GET', url, undefined, true);
        if (response.status === 404) {
          forget(book, remoteId);
          return;
        }
        if (contactFromGraph(parseJson(response.body), response.body).version !== version) {
          forget(book, remoteId);
          throw changedError();
        }
      }
      await request('DELETE', url, undefined, true);
      forget(book, remoteId);
    },
  };
}
