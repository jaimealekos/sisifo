// Igualdad de campos de contacto, sin depender del orden de las claves.

import type { ContactFields } from '../model.ts';
import type { ContactSource, RemoteBook } from '../source.ts';

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    return keys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
  }
  return false;
}

export function sameFields(a: ContactFields, b: ContactFields): boolean {
  return sameValue(a, b);
}

/** Iguales tal como los guardaría el servicio. */
export function sameStoredFields(
  source: ContactSource,
  book: RemoteBook,
  a: ContactFields,
  b: ContactFields,
): boolean {
  return sameFields(source.storedFields(book, a), source.storedFields(book, b));
}
