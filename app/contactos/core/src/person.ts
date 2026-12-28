// Utilidades de presentación, búsqueda y comparación de contactos.

import type { ContactFields, FieldName, StoredContact } from './model.ts';

const COLLATOR = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/** Dígitos mínimos para buscar por teléfono. */
const MIN_PHONE_DIGITS = 3;

/** Consulta formada solo por dígitos y signos habituales de un teléfono. */
const PHONE_QUERY = /^[\d\s+().-]+$/;

const FIELD_NAMES: readonly FieldName[] = [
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

/** Minúsculas y sin diacríticos. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Solo dígitos de un texto. */
function digitsOf(text: string): string {
  return text.replace(/\D/g, '');
}

/** Nombre visible de un contacto según sus campos. */
export function visibleName(f: ContactFields): string {
  const fullName = `${f.givenName} ${f.familyName}`.trim();
  const firstEmail = f.emails[0]?.value.trim() ?? '';
  const firstPhone = f.phones[0]?.value.trim() ?? '';
  return (
    f.displayName.trim()
    || fullName
    || f.company.trim()
    || firstEmail
    || firstPhone
    || ''
  );
}

/** Clave de ordenación por nombre de pila o por apellido. */
export function sortKey(f: ContactFields, by: 'given' | 'family'): string {
  const given = f.givenName.trim();
  const family = f.familyName.trim();
  const name = by === 'given' ? `${given} ${family}`.trim() : `${family} ${given}`.trim();
  return name || visibleName(f);
}

/** Compara dos contactos con el colador de español (base, numérico). */
export function compareContacts(a: StoredContact, b: StoredContact, by: 'given' | 'family'): number {
  return COLLATOR.compare(sortKey(a.fields, by), sortKey(b.fields, by));
}

/** Texto indexable de todos los campos salvo los teléfonos (que se buscan por dígitos). */
function searchableText(f: ContactFields): string {
  const parts: string[] = [
    f.givenName,
    f.familyName,
    f.displayName,
    f.nickname,
    f.company,
    f.department,
    f.jobTitle,
    f.notes,
    ...f.groups,
    ...f.emails.map((e) => `${e.value} ${e.label ?? ''}`),
    ...f.urls.map((u) => `${u.value} ${u.label ?? ''}`),
    ...f.addresses.map((a) =>
      `${a.street} ${a.city} ${a.region} ${a.postalCode} ${a.country} ${a.label ?? ''}`),
  ];
  if (f.birthday !== null) {
    parts.push(`${f.birthday.year ?? ''} ${f.birthday.month} ${f.birthday.day}`);
  }
  return fold(parts.join(' '));
}

/** ¿El contacto cumple la consulta? Sin acentos ni mayúsculas; todas las palabras. */
export function matches(f: ContactFields, query: string): boolean {
  const folded = fold(query.trim());
  if (folded === '') return true;
  const words = folded.split(/\s+/).filter((w) => w !== '');
  const text = searchableText(f);
  const phoneDigits = f.phones.map((p) => digitsOf(p.value));
  // Un teléfono escrito con espacios o signos se busca entero, no palabra a palabra.
  if (PHONE_QUERY.test(folded) && digitsOf(folded).length >= MIN_PHONE_DIGITS) {
    const digits = digitsOf(folded);
    if (phoneDigits.some((phone) => phone.includes(digits))) return true;
  }
  return words.every((word) => {
    if (text.includes(word)) return true;
    const digits = digitsOf(word);
    if (digits.length >= MIN_PHONE_DIGITS) {
      return phoneDigits.some((phone) => phone.includes(digits));
    }
    return false;
  });
}

/** Campos que difieren entre dos versiones del mismo contacto. */
export function changedFields(before: ContactFields, after: ContactFields): FieldName[] {
  const changed: FieldName[] = [];
  for (const name of FIELD_NAMES) {
    if (JSON.stringify(before[name]) !== JSON.stringify(after[name])) {
      changed.push(name);
    }
  }
  return changed;
}
