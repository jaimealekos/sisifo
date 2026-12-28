// Importar y exportar contactos en vCard: importar usa `splitCards`/`readCard`; exportar
// genera vCard 3.0 o conserva el original `raw` cuando la libreta es CardDAV.

import type { ContactFields, StoredContact } from '@contactos/core';
import { createCard, readCard, splitCards } from '../../../core/src/vcard/index.ts';

export interface ParsedVcf {
  cards: ContactFields[];
  skipped: number;
}

/** Lee todas las tarjetas de un `.vcf`; las de grupo y las ilegibles se cuentan como omitidas. */
export function parseVcf(text: string): ParsedVcf {
  const cards: ContactFields[] = [];
  let skipped = 0;
  for (const card of splitCards(text)) {
    try {
      const parsed = readCard(card);
      if (parsed.isGroup) {
        skipped += 1;
        continue;
      }
      cards.push(parsed.fields);
    } catch {
      skipped += 1;
    }
  }
  return { cards, skipped };
}

function labeledKey(item: { value: string; kind: string; label: string | null }): unknown {
  return [item.value, item.kind, item.label];
}

function addressKey(item: {
  street: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  kind: string;
  label: string | null;
}): unknown {
  return [item.street, item.city, item.region, item.postalCode, item.country, item.kind, item.label];
}

/** Igualdad estricta de campos, sin depender del orden de propiedades del objeto. */
export function sameContactFields(a: ContactFields, b: ContactFields): boolean {
  return JSON.stringify([
    a.givenName,
    a.familyName,
    a.displayName,
    a.nickname,
    a.company,
    a.department,
    a.jobTitle,
    a.emails.map(labeledKey),
    a.phones.map(labeledKey),
    a.urls.map(labeledKey),
    a.addresses.map(addressKey),
    a.birthday === null ? null : [a.birthday.year, a.birthday.month, a.birthday.day],
    a.notes,
    a.groups,
  ]) === JSON.stringify([
    b.givenName,
    b.familyName,
    b.displayName,
    b.nickname,
    b.company,
    b.department,
    b.jobTitle,
    b.emails.map(labeledKey),
    b.phones.map(labeledKey),
    b.urls.map(labeledKey),
    b.addresses.map(addressKey),
    b.birthday === null ? null : [b.birthday.year, b.birthday.month, b.birthday.day],
    b.notes,
    b.groups,
  ]);
}

function normalizeCard(type: 'raw' | 'created', card: string): string {
  const body = card.replace(/\r\n|\r|\n/g, '\r\n').replace(/(\r\n)+$/, '');
  return `${body}\r\n`;
}

/** Texto del `.vcf`: `raw` en libretas CardDAV sin cambios pendientes; vCard 3.0 en las demás. */
export function buildVcf(
  contacts: readonly StoredContact[],
  isCardDavBook: (bookId: string) => boolean,
  hasPendingChanges: (contact: StoredContact) => boolean = () => false,
): string {
  let out = '';
  for (const contact of contacts) {
    const usableRaw = isCardDavBook(contact.bookId)
      && contact.raw.trim() !== ''
      && !hasPendingChanges(contact);
    const text = usableRaw
      ? normalizeCard('raw', contact.raw)
      : normalizeCard('created', createCard(contact.remoteId, contact.fields));
    out += text;
  }
  return out;
}
