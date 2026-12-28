// Fuente de contactos sobre Google People API.

import { changedFields } from '../person.ts';
import { rebaseFields } from '../rebase.ts';
import { SourceError } from '../source.ts';
import type { Capabilities, ContactFields, StoredContact } from '../model.ts';
import type { ContactSource, HttpFn, HttpRequest, HttpResponse, RemoteBook } from '../source.ts';
import {
  GOOGLE_MODEL_FIELDS,
  MY_CONTACTS,
  PERSON_FIELDS,
  STARRED,
  STARRED_NAME,
  buildCreateLists,
  buildUpdateLists,
  changedPersonFields,
  isRecord,
  personNeedsGroups,
  personToContact,
  storedContactFields,
  versionOf,
  type JsonObject,
  type UserEdit,
} from './map.ts';
import { t } from '../i18n/index.ts';

export const GOOGLE_CONTACTS_SCOPES: readonly string[] = [
  'https://www.googleapis.com/auth/contacts',
  'openid',
  'email',
];

const API_BASE = 'https://people.googleapis.com/v1';
const API_HOST = 'people.googleapis.com';
const BOOK_ID = 'people/me';
const BOOK_NAME = 'Contactos';
const PAGE_SIZE = 1000;
const BATCH_SIZE = 200;
const RPC_NOT_FOUND = 5; // google.rpc.Code.NOT_FOUND

interface GroupCatalog {
  byResourceName: Map<string, string>;
  byName: Map<string, string>;
}

function capabilities(): Capabilities {
  return {
    readOnly: false,
    fields: [...GOOGLE_MODEL_FIELDS],
    maxEmails: null,
    emailLabels: true,
    phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
    customLabels: true,
    birthdayWithoutYear: true,
  };
}

function retryAfterMs(headers: Record<string, string>): number | null {
  let value: string | undefined;
  for (const [key, headerValue] of Object.entries(headers)) {
    if (key.toLowerCase() === 'retry-after') {
      value = headerValue;
      break;
    }
  }
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

/** Google dice el motivo del 403 en `error.details[].reason`; se busca en el texto, venga como venga. */
function forbiddenMessage(body: string): string {
  if (/SERVICE_DISABLED|accessNotConfigured/.test(body)) {
    return t('People API no está habilitada en tu proyecto de Google Cloud. Habilítala en APIs y servicios → Biblioteca, espera unos minutos y reintenta.');
  }
  if (/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions/.test(body)) {
    return t('Falta el permiso para ver tus contactos. Quita la cuenta, vuelve a añadirla y marca la casilla de los contactos en la página de Google.');
  }
  return t('Google denegó el acceso a los contactos. Comprueba que People API está habilitada en tu proyecto y que la cuenta tiene permiso.');
}

function statusError(status: number, headers: Record<string, string>, body: string): SourceError {
  if (status === 401) {
    return new SourceError('auth',
      t('La autorización de Google no es válida o ha caducado. Vuelve a conectar tu cuenta de Google en Ajustes.'), status);
  }
  if (status === 403) {
    return new SourceError('forbidden', forbiddenMessage(body), status);
  }
  if (status === 404) {
    return new SourceError('notFound',
      t('El contacto o grupo ya no existe en Google. Actualiza la lista e inténtalo de nuevo.'), status);
  }
  if (status === 409 || status === 412) {
    return new SourceError('conflict',
      t('El contacto ha cambiado en Google desde la última lectura. Recarga los contactos e inténtalo de nuevo.'), status);
  }
  if (status === 400 && /etag|failed_?precondition/i.test(body)) {
    return new SourceError('conflict',
      t('El contacto ha cambiado en Google desde la última lectura. Recarga los contactos e inténtalo de nuevo.'), status);
  }
  if (status === 429) {
    return new SourceError('rateLimit',
      t('Google ha limitado las peticiones. Espera un momento y vuelve a intentarlo.'), status, retryAfterMs(headers));
  }
  if (status >= 500 && status <= 599) {
    return new SourceError('server',
      t('Google no está disponible en este momento ({status}). Inténtalo de nuevo más tarde.', { status }), status);
  }
  return new SourceError('protocol',
    t('Google rechazó la petición ({status}). Revisa los datos del contacto e inténtalo de nuevo.', { status }), status);
}

function parseJson(body: string): JsonObject {
  if (body.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new SourceError('protocol', t('Google devolvió una respuesta ilegible. Inténtalo de nuevo.'));
  }
  if (!isRecord(parsed)) {
    throw new SourceError('protocol', t('Google devolvió una respuesta con un formato no esperado. Inténtalo de nuevo.'));
  }
  return parsed;
}

function validateNextUrl(link: string, currentUrl: string): string {
  let url: URL;
  try {
    url = new URL(link, currentUrl);
  } catch {
    throw new SourceError('protocol', t('Google devolvió una URL de página no válida; no se sigue.'));
  }
  if (url.protocol !== 'https:' || url.host.toLowerCase() !== API_HOST) {
    throw new SourceError('protocol', t('Google devolvió una URL de página de otro servidor; no se sigue por seguridad.'));
  }
  return url.toString();
}

function nextPageUrl(data: JsonObject, currentUrl: string): string | null {
  const link = data['nextLink'];
  if (typeof link === 'string' && link.trim() !== '') return validateNextUrl(link.trim(), currentUrl);
  const token = data['nextPageToken'];
  if (typeof token === 'string' && token !== '') {
    const url = new URL(currentUrl);
    url.searchParams.set('pageToken', token);
    return url.toString();
  }
  return null;
}

function connectionsUrl(): string {
  const params = new URLSearchParams();
  params.set('personFields', PERSON_FIELDS);
  params.set('pageSize', String(PAGE_SIZE));
  return `${API_BASE}/people/me/connections?${params.toString()}`;
}

function groupsUrl(): string {
  const params = new URLSearchParams();
  params.set('pageSize', String(PAGE_SIZE));
  return `${API_BASE}/contactGroups?${params.toString()}`;
}

function groupDiff(before: readonly string[], after: readonly string[]): { toAdd: string[]; toRemove: string[] } {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    toAdd: [...new Set(after)].filter((name) => !beforeSet.has(name)),
    toRemove: [...new Set(before)].filter((name) => !afterSet.has(name)),
  };
}

function rawPersonOf(raw: string): JsonObject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SourceError('protocol',
      t('La copia local del contacto está dañada. Actualiza los contactos e inténtalo de nuevo.'));
  }
  if (!isRecord(parsed)) {
    throw new SourceError('protocol',
      t('La copia local del contacto está dañada. Actualiza los contactos e inténtalo de nuevo.'));
  }
  return parsed;
}

/**
 * Grupos que el usuario quitó y en Google tienen ahora otro nombre: se localizan por las
 * pertenencias de la copia local y se devuelven con su nombre actual.
 */
function renamedRemovals(
  currentRaw: JsonObject,
  edit: UserEdit,
  catalog: GroupCatalog,
): string[] {
  const seen = edit.before.groups;
  const lost = seen.filter((name) => !catalog.byName.has(name));
  const lostRemoved = lost.filter((name) => !edit.after.groups.includes(name));
  if (lostRemoved.length === 0) return [];
  const renamed = personToContact(currentRaw, catalog.byResourceName).fields.groups
    .filter((name) => !seen.includes(name));
  // Sin candidatos, el grupo se borró en Google y ya no hay nada que quitar.
  if (renamed.length === 0) return [];
  if (lostRemoved.length < lost.length) {
    throw new SourceError('protocol',
      t('Los grupos han cambiado de nombre en Google y no se sabe cuál quitar. Actualiza los contactos e inténtalo de nuevo.'));
  }
  return renamed;
}

function readBatchEntry(entry: unknown): { requested: string; person: JsonObject | null } {
  if (!isRecord(entry)) {
    throw new SourceError('protocol',
      t('Google devolvió un resultado de lectura con un formato no esperado. Inténtalo de nuevo.'));
  }
  const person = isRecord(entry['person']) ? entry['person'] : null;
  const requested = [entry['requestedResourceName'], person?.['resourceName']]
    .find((name): name is string => typeof name === 'string' && name !== '');
  if (requested === undefined) {
    throw new SourceError('protocol',
      t('Google devolvió un resultado de lectura sin identificador. Inténtalo de nuevo.'));
  }
  const httpCode = typeof entry['httpStatusCode'] === 'number' ? entry['httpStatusCode'] : 200;
  const status = entry['status'];
  const rpcCode = isRecord(status) && typeof status['code'] === 'number' ? status['code'] : 0;
  if (httpCode === 404 || rpcCode === RPC_NOT_FOUND) return { requested, person: null };
  if (httpCode >= 400) throw statusError(httpCode, {}, '');
  if (rpcCode !== 0) {
    throw new SourceError('server',
      t('Google no pudo leer un contacto (código {rpcCode}). Inténtalo de nuevo más tarde.', { rpcCode }));
  }
  if (person === null) {
    throw new SourceError('protocol',
      t('Google devolvió un resultado de lectura sin la persona esperada. Inténtalo de nuevo.'));
  }
  return { requested, person };
}

function resourceNameOf(person: JsonObject, message: string): string {
  const resourceName = typeof person['resourceName'] === 'string' ? person['resourceName'] : '';
  if (resourceName === '') throw new SourceError('protocol', message);
  return resourceName;
}

export function googleSource(http: HttpFn, authorization: () => Promise<string>): ContactSource {
  const cache = new Map<string, Omit<StoredContact, 'bookId'>>();
  let writeTail: Promise<unknown> = Promise.resolve();

  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const result = writeTail.then(task, task);
    writeTail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function authorizationHeader(): Promise<string> {
    try {
      return await authorization();
    } catch (error) {
      if (error instanceof SourceError) throw error;
      // El mensaje original no se copia: puede llevar el token.
      throw new SourceError('network',
        t('No se pudo obtener la autorización de Google. Comprueba la conexión de red e inténtalo de nuevo.'));
    }
  }

  async function httpJson(method: string, url: string, body?: unknown, requireBody = false): Promise<JsonObject> {
    const headers: Record<string, string> = { authorization: await authorizationHeader() };
    let payload: string | undefined;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const request: HttpRequest = { method, url, headers };
    if (payload !== undefined) request.body = payload;
    let response: HttpResponse;
    try {
      response = await http(request);
    } catch {
      throw new SourceError('network',
        t('No hay conexión con Google. Comprueba la conexión de red e inténtalo de nuevo.'));
    }
    if (response.status < 200 || response.status >= 300) {
      throw statusError(response.status, response.headers, response.body);
    }
    if (requireBody && response.body.trim() === '') {
      throw new SourceError('protocol', t('Google devolvió una lista vacía de contenido. Inténtalo de nuevo.'));
    }
    return parseJson(response.body);
  }

  async function listPages(firstUrl: string, key: string, allowMissing: boolean): Promise<JsonObject[]> {
    const items: JsonObject[] = [];
    let url: string | null = firstUrl;
    let announced = 0; // mayor totalItems visto
    while (url !== null) {
      const data = await httpJson('GET', url, undefined, true);
      if (typeof data['totalItems'] === 'number') announced = Math.max(announced, data['totalItems']);
      if (allowMissing && !(key in data)) {
        url = nextPageUrl(data, url);
        continue;
      }
      const rawItems = data[key];
      if (!Array.isArray(rawItems)) {
        throw new SourceError('protocol',
          t('Google devolvió una lista con un formato no esperado. Actualiza los contactos e inténtalo de nuevo.'));
      }
      for (const item of rawItems) {
        if (!isRecord(item)) {
          throw new SourceError('protocol',
            t('Google devolvió un elemento de lista con un formato no esperado. Inténtalo de nuevo.'));
        }
        items.push(item);
      }
      url = nextPageUrl(data, url);
    }
    if (items.length === 0 && announced > 0) {
      throw new SourceError('protocol',
        t('Google anunció contactos pero no envió ninguno. Actualiza los contactos e inténtalo de nuevo.'));
    }
    return items;
  }

  async function loadGroups(): Promise<GroupCatalog> {
    const items = await listPages(groupsUrl(), 'contactGroups', false);
    const byResourceName = new Map<string, string>();
    const byName = new Map<string, string>();
    byResourceName.set(STARRED, STARRED_NAME);
    byName.set(STARRED_NAME, STARRED);
    for (const item of items) {
      const resourceName = typeof item['resourceName'] === 'string' ? item['resourceName'] : '';
      if (resourceName === '' || resourceName === MY_CONTACTS || resourceName === STARRED) continue;
      const groupType = typeof item['groupType'] === 'string' ? item['groupType'] : '';
      if (groupType !== '' && groupType !== 'USER_CONTACT_GROUP') continue;
      const name = typeof item['name'] === 'string' ? item['name'] : '';
      if (name === '') continue;
      byResourceName.set(resourceName, name);
      if (!byName.has(name)) byName.set(name, resourceName);
    }
    return { byResourceName, byName };
  }

  function toContact(
    person: JsonObject,
    groupNames: ReadonlyMap<string, string>,
  ): Omit<StoredContact, 'bookId'> {
    if (typeof person['resourceName'] !== 'string' || person['resourceName'] === '') {
      throw new SourceError('protocol',
        t('Google devolvió un contacto sin identificador. Actualiza los contactos e inténtalo de nuevo.'));
    }
    return personToContact(person, groupNames);
  }

  async function createGroup(name: string): Promise<string> {
    const data = await httpJson('POST', `${API_BASE}/contactGroups`, { contactGroup: { name } });
    return resourceNameOf(data,
      t('Google creó el grupo pero no devolvió su identificador. Actualiza los grupos e inténtalo de nuevo.'));
  }

  function checkModifyResponse(data: JsonObject): void {
    const notFound = data['notFoundResourceNames'];
    const cannotRemove = data['canNotRemoveLastContactGroupResourceNames'];
    const failed = (Array.isArray(notFound) && notFound.length > 0)
      || (Array.isArray(cannotRemove) && cannotRemove.length > 0);
    if (failed) {
      throw new SourceError('protocol',
        t('Google no aplicó todos los cambios de grupo. Actualiza los contactos e inténtalo de nuevo.'));
    }
  }

  async function modifyMembership(
    groupResourceName: string,
    personResourceName: string,
    action: 'add' | 'remove',
  ): Promise<void> {
    if (groupResourceName === MY_CONTACTS) return;
    const body = action === 'add'
      ? { resourceNamesToAdd: [personResourceName] }
      : { resourceNamesToRemove: [personResourceName] };
    const data = await httpJson('POST', `${API_BASE}/${groupResourceName}/members:modify`, body);
    checkModifyResponse(data);
  }

  async function resolveGroup(name: string, catalog: GroupCatalog): Promise<string> {
    const existing = catalog.byName.get(name);
    if (existing !== undefined) return existing;
    if (name === STARRED_NAME) return STARRED;
    const created = await createGroup(name);
    catalog.byName.set(name, created);
    catalog.byResourceName.set(created, name);
    return created;
  }

  async function applyGroupChanges(
    personResourceName: string,
    diff: { toAdd: string[]; toRemove: string[] },
    catalog: GroupCatalog,
  ): Promise<void> {
    for (const name of diff.toAdd) {
      const groupResourceName = await resolveGroup(name, catalog);
      await modifyMembership(groupResourceName, personResourceName, 'add');
    }
    for (const name of diff.toRemove) {
      if (name === STARRED_NAME) {
        await modifyMembership(STARRED, personResourceName, 'remove');
        continue;
      }
      const groupResourceName = catalog.byName.get(name);
      if (groupResourceName === undefined || groupResourceName === MY_CONTACTS) continue;
      await modifyMembership(groupResourceName, personResourceName, 'remove');
    }
  }

  async function fetchPerson(remoteId: string): Promise<JsonObject> {
    const params = new URLSearchParams();
    params.set('personFields', PERSON_FIELDS);
    return httpJson('GET', `${API_BASE}/${remoteId}?${params.toString()}`);
  }

  /** Guarda en memoria el contacto leído de una persona, pidiendo los grupos si hacen falta. */
  async function remember(
    person: JsonObject,
    catalog: GroupCatalog | null,
  ): Promise<Omit<StoredContact, 'bookId'>> {
    const groups = catalog ?? (personNeedsGroups(person) ? await loadGroups() : null);
    const contact = toContact(person, groups?.byResourceName ?? new Map());
    cache.set(contact.remoteId, contact);
    return contact;
  }

  // Los grupos van en la propia creación: si fallara un paso posterior, reintentar duplicaría.
  async function createImpl(fields: ContactFields): Promise<Omit<StoredContact, 'bookId'>> {
    const body = buildCreateLists(fields);
    let catalog: GroupCatalog | null = null;
    if (fields.groups.length > 0) {
      catalog = await loadGroups();
      const resourceNames = [MY_CONTACTS];
      for (const name of new Set(fields.groups)) resourceNames.push(await resolveGroup(name, catalog));
      body['memberships'] = resourceNames.map((contactGroupResourceName) =>
        ({ contactGroupMembership: { contactGroupResourceName } }));
    }
    const person = await httpJson('POST', `${API_BASE}/people:createContact`, body);
    resourceNameOf(person,
      t('Google creó el contacto pero no devolvió su identificador. Actualiza los contactos e inténtalo de nuevo.'));
    return remember(person, catalog);
  }

  async function patchPerson(
    baselineRaw: JsonObject,
    version: string | null,
    body: JsonObject,
    apiFields: readonly string[],
  ): Promise<JsonObject> {
    const remoteId = resourceNameOf(baselineRaw,
      t('La copia local del contacto no tiene identificador. Actualiza los contactos e inténtalo de nuevo.'));
    const personBody: JsonObject = { ...body, resourceName: remoteId };
    const etag = version ?? baselineRaw['etag'];
    if (typeof etag === 'string') personBody['etag'] = etag;
    if (baselineRaw['metadata'] !== undefined) personBody['metadata'] = baselineRaw['metadata'];
    const params = new URLSearchParams();
    params.set('updatePersonFields', apiFields.join(','));
    const response = await httpJson('PATCH', `${API_BASE}/${remoteId}:updateContact?${params.toString()}`, personBody);
    resourceNameOf(response,
      t('Google actualizó el contacto pero devolvió una respuesta con formato no esperado. Inténtalo de nuevo.'));
    return response;
  }

  // members:modify y deleteContact no admiten etag: antes se compara la versión.
  async function assertUnchanged(remoteId: string, version: string | null): Promise<void> {
    if (versionOf(await fetchPerson(remoteId)) !== version) {
      throw new SourceError('conflict',
        t('El contacto ha cambiado en Google desde la última lectura. Recarga los contactos e inténtalo de nuevo.'));
    }
  }

  async function updateImpl(
    current: Omit<StoredContact, 'bookId'>,
    fields: ContactFields,
    force: boolean,
  ): Promise<Omit<StoredContact, 'bookId'>> {
    const currentRaw = rawPersonOf(current.raw);
    const baselineRaw = force ? await fetchPerson(current.remoteId) : currentRaw;
    let catalog = personNeedsGroups(currentRaw) || personNeedsGroups(baselineRaw) ? await loadGroups() : null;
    const groupNames: ReadonlyMap<string, string> = catalog?.byResourceName ?? new Map();
    const baseline = toContact(baselineRaw, groupNames);
    const edit: UserEdit = { before: current.fields, after: fields };
    const effective = rebaseFields(current.fields, fields, baseline.fields).fields;
    if (catalog !== null) {
      const renamed = renamedRemovals(currentRaw, edit, catalog);
      effective.groups = effective.groups.filter((name) => !renamed.includes(name));
    }
    const diff = groupDiff(baseline.fields.groups, effective.groups);
    const groupChanged = diff.toAdd.length > 0 || diff.toRemove.length > 0;
    const apiFields = changedPersonFields(changedFields(baseline.fields, effective));
    const version = force ? baseline.version : current.version;
    if (!force && apiFields.length === 0 && groupChanged) await assertUnchanged(baseline.remoteId, version);
    let person = baselineRaw;
    if (apiFields.length > 0) {
      const body = buildUpdateLists(effective, edit, apiFields, baselineRaw, groupNames);
      person = await patchPerson(baselineRaw, version, body, apiFields);
    }
    if (groupChanged) {
      catalog ??= await loadGroups();
      const remoteId = resourceNameOf(person, t('El contacto no tiene identificador. Actualiza los contactos.'));
      await applyGroupChanges(remoteId, diff, catalog);
      person = await fetchPerson(remoteId);
    }
    return remember(person, catalog);
  }

  /** Tras un conflicto, lo guardado en memoria ya no vale: el siguiente `fetch` lo relee. */
  async function updateAndForget(
    current: Omit<StoredContact, 'bookId'>,
    fields: ContactFields,
    force: boolean,
  ): Promise<Omit<StoredContact, 'bookId'>> {
    try {
      return await updateImpl(current, fields, force);
    } catch (error) {
      if (error instanceof SourceError && error.kind === 'conflict') cache.delete(current.remoteId);
      throw error;
    }
  }

  async function fetchBatch(remoteIds: string[]): Promise<void> {
    const params = new URLSearchParams();
    for (const id of remoteIds) params.append('resourceNames', id);
    params.set('personFields', PERSON_FIELDS);
    const data = await httpJson('GET', `${API_BASE}/people:batchGet?${params.toString()}`);
    const responses = data['responses'];
    if (!Array.isArray(responses)) {
      throw new SourceError('protocol',
        t('Google devolvió una respuesta de lectura con un formato no esperado. Inténtalo de nuevo.'));
    }
    const entries = responses.map(readBatchEntry);
    const answered = new Set(entries.map((entry) => entry.requested));
    if (remoteIds.some((id) => !answered.has(id))) {
      throw new SourceError('protocol',
        t('Google no respondió por todos los contactos pedidos. Actualiza los contactos e inténtalo de nuevo.'));
    }
    let catalog: GroupCatalog | null = null;
    for (const { requested, person } of entries) {
      if (person === null) continue;
      if (catalog === null && personNeedsGroups(person)) catalog = await loadGroups();
      const contact = await remember(person, catalog);
      cache.set(requested, contact);
    }
  }

  async function removeImpl(remoteId: string, version: string | null): Promise<void> {
    try {
      if (version !== null) await assertUnchanged(remoteId, version);
      await httpJson('DELETE', `${API_BASE}/${remoteId}:deleteContact`);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      if (error.kind === 'conflict') cache.delete(remoteId);
      if (error.kind !== 'notFound') throw error;
    }
    cache.delete(remoteId);
  }

  return {
    async listBooks(): Promise<RemoteBook[]> {
      return [{ remoteId: BOOK_ID, name: BOOK_NAME, capabilities: capabilities() }];
    },

    async listVersions(_book: RemoteBook): Promise<Map<string, string | null>> {
      cache.clear();
      const persons = await listPages(connectionsUrl(), 'connections', true);
      let groupNames: ReadonlyMap<string, string> = new Map();
      if (persons.some(personNeedsGroups)) {
        groupNames = (await loadGroups()).byResourceName;
      }
      const versions = new Map<string, string | null>();
      for (const person of persons) {
        const contact = toContact(person, groupNames);
        cache.set(contact.remoteId, contact);
        versions.set(contact.remoteId, contact.version);
      }
      return versions;
    },

    async fetch(_book: RemoteBook, remoteIds: string[]): Promise<Array<Omit<StoredContact, 'bookId'>>> {
      const missing = [...new Set(remoteIds)].filter((id) => !cache.has(id));
      for (let offset = 0; offset < missing.length; offset += BATCH_SIZE) {
        await fetchBatch(missing.slice(offset, offset + BATCH_SIZE));
      }
      const result: Array<Omit<StoredContact, 'bookId'>> = [];
      for (const id of remoteIds) {
        const contact = cache.get(id);
        if (contact !== undefined) result.push(contact);
      }
      return result;
    },

    create(_book: RemoteBook, fields: ContactFields): Promise<Omit<StoredContact, 'bookId'>> {
      return enqueueWrite(() => createImpl(fields));
    },

    storedFields(_book: RemoteBook, fields: ContactFields): ContactFields {
      return storedContactFields(fields);
    },

    update(
      _book: RemoteBook,
      current: Omit<StoredContact, 'bookId'>,
      fields: ContactFields,
      opts?: { force?: boolean },
    ): Promise<Omit<StoredContact, 'bookId'>> {
      return enqueueWrite(() => updateAndForget(current, fields, opts?.force === true));
    },

    remove(_book: RemoteBook, remoteId: string, version: string | null): Promise<void> {
      return enqueueWrite(() => removeImpl(remoteId, version));
    },
  };
}
