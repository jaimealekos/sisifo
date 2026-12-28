// Fuente de contactos CardDAV.

import type {
  Capabilities,
  ContactFields,
  FieldName,
  StoredContact,
} from '../model.ts';
import {
  SourceError,
  type ContactSource,
  type HttpFn,
  type RemoteBook,
} from '../source.ts';
import { rebaseFields } from '../rebase.ts';
import { createCard, patchCard, readCard } from '../vcard/index.ts';
import { canForwardAuthorization, CardDavClient, hostOf, stripCredentials } from './client.ts';
import { t } from '../i18n/index.ts';

const ALL_FIELDS: readonly FieldName[] = [
  'givenName',
  'familyName',
  'displayName',
  'nickname',
  'company',
  'department',
  'jobTitle',
  'emails',
  'phones',
  'urls',
  'addresses',
  'birthday',
  'notes',
  'groups',
];

function capabilitiesOf(readOnly: boolean): Capabilities {
  return {
    readOnly,
    fields: [...ALL_FIELDS],
    maxEmails: null,
    emailLabels: true,
    phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
    customLabels: true,
    birthdayWithoutYear: true,
  };
}

function assertWritableTarget(bookUrl: string, remoteId: string): void {
  if (canForwardAuthorization(bookUrl, remoteId)) return;
  throw new SourceError(
    'protocol',
    t('La tarjeta de {url} apunta a otro servidor ({host}); no se envía la contraseña.', { url: stripCredentials(bookUrl), host: hostOf(remoteId) }),
  );
}

function parseStored(
  remoteId: string,
  raw: string,
  version: string | null,
): Omit<StoredContact, 'bookId'> {
  let parsed;
  try {
    parsed = readCard(raw);
  } catch {
    throw new SourceError(
      'protocol',
      t('El servidor devolvió una tarjeta ilegible ({remoteId}). Revísala en el servidor.', { remoteId }),
    );
  }
  return {
    remoteId,
    version,
    raw,
    fields: parsed.fields,
    photo: parsed.photo,
  };
}

export function cardDavSource(
  http: HttpFn,
  serverUrl: string,
  authorization: () => Promise<string>,
  newUid: () => string,
): ContactSource {
  const client = new CardDavClient(http, authorization);

  async function reread(
    remoteId: string,
    fallbackEtag: string | null,
  ): Promise<Omit<StoredContact, 'bookId'>> {
    const { card, etag } = await client.getCard(remoteId);
    return parseStored(remoteId, card, etag ?? fallbackEtag);
  }

  return {
    async listBooks(): Promise<RemoteBook[]> {
      const books = await client.discover(serverUrl);
      return books.map((book) => ({
        remoteId: book.url,
        name: book.name,
        capabilities: capabilitiesOf(book.readOnly),
      }));
    },

    async listVersions(book: RemoteBook): Promise<Map<string, string | null>> {
      return client.listEtags(book.remoteId);
    },

    async fetch(book: RemoteBook, remoteIds: string[]): Promise<Array<Omit<StoredContact, 'bookId'>>> {
      const items = await client.multiget(book.remoteId, remoteIds);
      const contacts: Array<Omit<StoredContact, 'bookId'>> = [];
      for (const item of items) {
        let parsed;
        try {
          parsed = readCard(item.card);
        } catch (error) {
          const reason = error instanceof Error ? error.message : t('tarjeta no válida');
          console.warn(`No se pudo leer la tarjeta ${item.href}: ${reason}`);
          continue;
        }
        if (parsed.isGroup) continue;
        contacts.push({
          remoteId: item.href,
          version: item.etag,
          raw: item.card,
          fields: parsed.fields,
          photo: parsed.photo,
        });
      }
      return contacts;
    },

    async create(book: RemoteBook, fields: ContactFields): Promise<Omit<StoredContact, 'bookId'>> {
      const uid = newUid();
      const card = createCard(uid, fields);
      const base = book.remoteId.endsWith('/') ? book.remoteId : `${book.remoteId}/`;
      const href = `${base}${encodeURIComponent(uid)}.vcf`;
      assertWritableTarget(book.remoteId, href);
      const etag = await client.put(href, card, { create: true, etag: null });
      try {
        return await reread(href, etag);
      } catch (error) {
        // La tarjeta ya está creada: fallar aquí llevaría a crearla otra vez.
        const reason = error instanceof Error ? error.message : 'error desconocido';
        console.warn(`Tarjeta creada pero no releída ${href}: ${reason}`);
        return parseStored(href, card, etag);
      }
    },

    storedFields(_book: RemoteBook, fields: ContactFields): ContactFields {
      return readCard(createCard('stored-fields', fields)).fields; // el UID no forma parte de los campos
    },

    async update(
      book: RemoteBook,
      current: Omit<StoredContact, 'bookId'>,
      fields: ContactFields,
      opts?: { force?: boolean },
    ): Promise<Omit<StoredContact, 'bookId'>> {
      assertWritableTarget(book.remoteId, current.remoteId);
      const force = opts?.force === true;
      let base = current;
      let next = fields;
      if (force) { // el servidor tiene otra versión: los cambios del usuario van sobre ella
        base = await reread(current.remoteId, current.version);
        next = rebaseFields(current.fields, fields, base.fields).fields;
      }
      const card = patchCard(base.raw, base.fields, next);
      const etag = await client.put(current.remoteId, card, { create: false, etag: current.version, force });
      return reread(current.remoteId, etag);
    },

    async remove(book: RemoteBook, remoteId: string, version: string | null): Promise<void> {
      assertWritableTarget(book.remoteId, remoteId);
      await client.remove(remoteId, version);
    },
  };
}
