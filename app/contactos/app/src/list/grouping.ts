// Agrupar, ordenar y filtrar contactos para la lista (sin React).
import { matches, sortKey, visibleName, type ContactFields } from '@contactos/core';
import type { AccountView, BookView, ContactView, ContactosSettings } from '../platform.ts';

export interface ContactEntry {
  key: string;
  contact: ContactView;
  book: BookView;
  account: AccountView | null;
  name: string;
  subtitle: string;
  /** Letra de grupo: A–Z sin acento, o «#». */
  letter: string;
  sortKey: string;
}

const COLLATOR = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

export function contactKey(bookId: string, remoteId: string): string {
  return `${bookId}\u0000${remoteId}`;
}

export function contactSubtitle(f: ContactFields): string {
  return f.company.trim() || f.emails[0]?.value.trim() || f.phones[0]?.value.trim() || '';
}

function foldLetter(text: string): string {
  const first = Array.from(text.trim())[0];
  if (first === undefined) return '#';
  const folded = first.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  return /^[A-Z]$/.test(folded) ? folded : '#';
}

export function letterOf(name: string): string {
  return foldLetter(name);
}

export function buildEntries(
  contacts: readonly ContactView[],
  books: readonly BookView[],
  accounts: readonly AccountView[],
  sortBy: ContactosSettings['sortBy'],
): ContactEntry[] {
  const bookById = new Map(books.map((book) => [book.id, book]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const entries: ContactEntry[] = [];
  for (const contact of contacts) {
    const book = bookById.get(contact.bookId);
    if (book === undefined || !book.visible) continue;
    const keyText = sortKey(contact.fields, sortBy);
    const name = visibleName(contact.fields);
    entries.push({
      key: contactKey(contact.bookId, contact.remoteId),
      contact,
      book,
      account: accountById.get(book.accountId) ?? null,
      name,
      subtitle: contactSubtitle(contact.fields),
      letter: letterOf(keyText || name),
      sortKey: keyText,
    });
  }
  entries.sort((a, b) => {
    const byKey = COLLATOR.compare(a.sortKey, b.sortKey);
    if (byKey !== 0) return byKey;
    const byName = COLLATOR.compare(a.name, b.name);
    if (byName !== 0) return byName;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  return entries;
}

export function filterEntries(entries: readonly ContactEntry[], query: string, group: string | null): ContactEntry[] {
  return entries.filter((entry) => {
    if (group !== null && !entry.contact.fields.groups.includes(group)) return false;
    return matches(entry.contact.fields, query);
  });
}

export function groupsOf(entries: readonly ContactEntry[]): string[] {
  const groups = new Set<string>();
  for (const entry of entries) {
    for (const group of entry.contact.fields.groups) {
      const name = group.trim();
      if (name !== '') groups.add(name);
    }
  }
  return [...groups].sort(COLLATOR.compare);
}
