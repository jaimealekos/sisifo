// Bajada de una libreta a la copia local.

import type { StoredContact } from '../model.ts';
import { SourceError } from '../source.ts';
import { errorOf } from './upload.ts';
import type { SyncContext } from './upload.ts';
import { t } from '../i18n/index.ts';

/** Con más contactos locales que estos, una lista vacía del servidor no borra nada. */
const EMPTY_LIST_LIMIT = 5;

export async function download(ctx: SyncContext): Promise<SourceError | null> {
  const { cache, outbox, book, source } = ctx;
  const contacts = cache.get(book.id).contacts;
  let versions: Map<string, string | null>;
  let fetched: Array<Omit<StoredContact, 'bookId'>> = [];
  let toFetch: string[];
  try {
    versions = await source.listVersions(book.remote);
    if (versions.size === 0 && Object.keys(contacts).length > EMPTY_LIST_LIMIT) {
      return new SourceError(
        'protocol',
        t('El servidor no devolvió ningún contacto y la copia local tiene más de {EMPTY_LIST_LIMIT}; no se borra nada.', { EMPTY_LIST_LIMIT }),
      );
    }
    toFetch = [...versions]
      .filter(([remoteId, version]) => contacts[remoteId]?.version !== version)
      .map(([remoteId]) => remoteId);
    if (toFetch.length > 0) fetched = await source.fetch(book.remote, toFetch);
  } catch (caught) {
    return errorOf(caught);
  }
  // Uno listado que `fetch` no devuelve conserva su copia local.
  const gone = Object.keys(contacts)
    .filter((remoteId) => !versions.has(remoteId) && !outbox.hasPending(book.id, remoteId));
  for (const remoteId of gone) delete contacts[remoteId];
  for (const contact of fetched) contacts[contact.remoteId] = { ...contact, bookId: book.id };
  const changed = gone.length + fetched.length;
  if (changed > 0) {
    await cache.replace(book.id, contacts, ctx.now());
    ctx.result.changed += changed;
  }
  return null;
}
