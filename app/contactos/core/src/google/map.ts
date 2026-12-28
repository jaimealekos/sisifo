// Traducción pura entre la persona de Google People API y el modelo de contactos.

import { SourceError } from '../source.ts';
import type { ContactFields, FieldName, LabelKind, Labeled, PartialDate, PostalAddress, StoredContact } from '../model.ts';
import { t } from '../i18n/index.ts';

export type JsonObject = Record<string, unknown>;

export const PERSON_FIELDS = 'names,nicknames,organizations,emailAddresses,phoneNumbers,urls,addresses,birthdays,biographies,memberships,photos,metadata';

export const GOOGLE_MODEL_FIELDS: readonly FieldName[] = [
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

export const MY_CONTACTS = 'contactGroups/myContacts';
export const STARRED = 'contactGroups/starred';
export const STARRED_NAME = 'Destacados';

const ADDRESS_PARTS = ['street', 'city', 'region', 'postalCode', 'country'] as const;
const API_ADDRESS_KEYS = {
  street: 'streetAddress',
  city: 'city',
  region: 'region',
  postalCode: 'postalCode',
  country: 'country',
} as const;
const ORGANIZATION_KEYS = [
  ['company', 'name'],
  ['department', 'department'],
  ['jobTitle', 'title'],
] as const;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function recordList(value: unknown): JsonObject[] {
  return asArray(value).filter(isRecord);
}

function isPrimary(item: JsonObject): boolean {
  const metadata = item['metadata'];
  return isRecord(metadata) && metadata['primary'] === true;
}

function chosenIndex(items: unknown[], accepts: (item: JsonObject) => boolean): number {
  let first = -1;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isRecord(item) || !accepts(item)) continue;
    if (first < 0) first = i;
    if (isPrimary(item)) return i;
  }
  return first;
}

function chosenRecord(person: JsonObject, key: string, accepts: (item: JsonObject) => boolean): JsonObject | undefined {
  const items = asArray(person[key]);
  const index = chosenIndex(items, accepts);
  const item = index >= 0 ? items[index] : undefined;
  return isRecord(item) ? item : undefined;
}

function extrasFor(person: JsonObject, key: string, accepts: (item: JsonObject) => boolean): unknown[] {
  const items = asArray(person[key]);
  const index = chosenIndex(items, accepts);
  return items.filter((_, i) => i !== index);
}

function sourceType(item: JsonObject): string | null {
  const metadata = item['metadata'];
  const source = isRecord(metadata) ? metadata['source'] : undefined;
  return isRecord(source) ? text(source['type']) : null;
}

/** Elemento editable de un campo único (nombres, notas): el de fuente CONTACT, nunca el del perfil. */
function contactElement(person: JsonObject, key: string, accepts: (item: JsonObject) => boolean): JsonObject | undefined {
  const items = recordList(person[key]).filter(accepts);
  const contact = items.find((item) => sourceType(item) === 'CONTACT');
  if (contact !== undefined) return contact;
  const unsourced = items.filter((item) => sourceType(item) === null);
  return unsourced.find(isPrimary) ?? unsourced[0];
}

function readKind(item: JsonObject): { kind: LabelKind; label: string | null } {
  const rawType = text(item['type']).trim();
  const lower = rawType.toLowerCase();
  const explicit = typeof item['label'] === 'string' && item['label'].trim() !== '' ? item['label'] : null;
  if (lower === 'home' || lower === 'work' || lower === 'mobile' || lower === 'other') {
    return { kind: lower, label: null };
  }
  if (lower === '') return { kind: 'other', label: null };
  if (lower === 'custom') {
    const formatted = text(item['formattedType']).trim();
    return { kind: 'custom', label: explicit ?? (formatted !== '' ? formatted : null) };
  }
  return { kind: 'custom', label: explicit ?? rawType };
}

function writeKind(entry: { kind: LabelKind; label: string | null }): JsonObject {
  if (entry.kind === 'custom') {
    const label = entry.label === null ? '' : entry.label.trim();
    return label !== '' ? { type: label } : { type: 'other' };
  }
  return { type: entry.kind };
}

function labeledPairs(person: JsonObject, key: string): Array<{ entry: Labeled; raw: JsonObject }> {
  const result: Array<{ entry: Labeled; raw: JsonObject }> = [];
  for (const item of recordList(person[key])) {
    if (typeof item['value'] !== 'string' || item['value'] === '') continue;
    const kind = readKind(item);
    result.push({ entry: { value: item['value'], kind: kind.kind, label: kind.label }, raw: item });
  }
  return result;
}

function mainLabeled(person: JsonObject, key: string): Labeled[] {
  return labeledPairs(person, key).map((pair) => pair.entry);
}

function hasAddressContent(item: JsonObject): boolean {
  return ['streetAddress', 'city', 'region', 'postalCode', 'country', 'formattedValue'].some(
    (key) => typeof item[key] === 'string' && item[key] !== '',
  );
}

function addressEntry(item: JsonObject): PostalAddress {
  const kind = readKind(item);
  const structured = ADDRESS_PARTS.some((part) => text(item[API_ADDRESS_KEYS[part]]) !== '');
  return {
    street: structured ? text(item['streetAddress']) : text(item['formattedValue']),
    city: text(item['city']),
    region: text(item['region']),
    postalCode: text(item['postalCode']),
    country: text(item['country']),
    kind: kind.kind,
    label: kind.label,
  };
}

function addressPairs(person: JsonObject): Array<{ entry: PostalAddress; raw: JsonObject }> {
  const result: Array<{ entry: PostalAddress; raw: JsonObject }> = [];
  for (const item of recordList(person['addresses'])) {
    if (!hasAddressContent(item)) continue;
    result.push({ entry: addressEntry(item), raw: item });
  }
  return result;
}

function mainAddresses(person: JsonObject): PostalAddress[] {
  return addressPairs(person).map((pair) => pair.entry);
}

function hasValidDate(item: JsonObject): boolean {
  const date = item['date'];
  return isRecord(date) && typeof date['month'] === 'number' && typeof date['day'] === 'number';
}

function readBirthday(person: JsonObject): PartialDate | null {
  const item = chosenRecord(person, 'birthdays', hasValidDate);
  if (item === undefined) return null;
  const date = item['date'];
  if (!isRecord(date)) return null;
  const yearValue = date['year'];
  const year = typeof yearValue === 'number' && yearValue > 0 ? yearValue : null;
  const month = typeof date['month'] === 'number' ? date['month'] : 0;
  const day = typeof date['day'] === 'number' ? date['day'] : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function readGroups(person: JsonObject, groupNames: ReadonlyMap<string, string>): string[] {
  const names: string[] = [];
  for (const membership of recordList(person['memberships'])) {
    const link = membership['contactGroupMembership'];
    if (!isRecord(link)) continue;
    const resourceName = text(link['contactGroupResourceName']);
    if (resourceName === '' || resourceName === MY_CONTACTS) continue;
    const name = resourceName === STARRED ? STARRED_NAME : groupNames.get(resourceName);
    if (name === undefined || name === '' || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

export function personNeedsGroups(person: JsonObject): boolean {
  for (const membership of recordList(person['memberships'])) {
    const link = membership['contactGroupMembership'];
    if (!isRecord(link)) continue;
    const resourceName = text(link['contactGroupResourceName']);
    if (resourceName !== '' && resourceName !== MY_CONTACTS && resourceName !== STARRED) return true;
  }
  return false;
}

export function versionOf(person: JsonObject): string | null {
  const etag = person['etag'];
  return typeof etag === 'string' && etag !== '' ? etag : null;
}

export function photoOf(person: JsonObject): string | null {
  const usable = recordList(person['photos']).filter((item) => {
    if (item['default'] === true) return false;
    const url = item['url'];
    return typeof url === 'string' && (url.startsWith('https://') || url.startsWith('data:'));
  });
  const chosen = usable.find(isPrimary) ?? usable[0];
  return chosen === undefined ? null : (chosen['url'] as string);
}

function displayNameOf(names: JsonObject | undefined): string {
  if (names === undefined) return '';
  const display = text(names['displayName']);
  return display !== '' ? display : text(names['unstructuredName']);
}

export function personToContact(
  person: JsonObject,
  groupNames: ReadonlyMap<string, string>,
): Omit<StoredContact, 'bookId'> {
  const remoteId = text(person['resourceName']);
  const names = contactElement(person, 'names', () => true) ?? chosenRecord(person, 'names', () => true);
  const nicknames = chosenRecord(person, 'nicknames', (item) => typeof item['value'] === 'string');
  const organizations = chosenRecord(person, 'organizations', () => true);
  const hasText = (item: JsonObject): boolean => typeof item['value'] === 'string';
  const biographies = contactElement(person, 'biographies', hasText) ?? chosenRecord(person, 'biographies', hasText);
  return {
    remoteId,
    version: versionOf(person),
    raw: JSON.stringify(person),
    fields: {
      givenName: names === undefined ? '' : text(names['givenName']),
      familyName: names === undefined ? '' : text(names['familyName']),
      displayName: displayNameOf(names),
      nickname: nicknames === undefined ? '' : text(nicknames['value']),
      company: organizations === undefined ? '' : text(organizations['name']),
      department: organizations === undefined ? '' : text(organizations['department']),
      jobTitle: organizations === undefined ? '' : text(organizations['title']),
      emails: mainLabeled(person, 'emailAddresses'),
      phones: mainLabeled(person, 'phoneNumbers'),
      urls: mainLabeled(person, 'urls'),
      addresses: mainAddresses(person),
      birthday: readBirthday(person),
      notes: biographies === undefined ? '' : text(biographies['value']),
      groups: readGroups(person, groupNames),
    },
    photo: photoOf(person),
  };
}

const FIELD_TO_API: Partial<Record<FieldName, string>> = {
  givenName: 'names',
  familyName: 'names',
  displayName: 'names',
  nickname: 'nicknames',
  company: 'organizations',
  department: 'organizations',
  jobTitle: 'organizations',
  emails: 'emailAddresses',
  phones: 'phoneNumbers',
  urls: 'urls',
  addresses: 'addresses',
  birthday: 'birthdays',
  notes: 'biographies',
};

export function changedPersonFields(changed: readonly FieldName[]): string[] {
  const result: string[] = [];
  for (const field of changed) {
    const api = FIELD_TO_API[field];
    if (api !== undefined && !result.includes(api)) result.push(api);
  }
  return result;
}

/**
 * Para cada elemento deseado, el índice del original del que procede: primero los idénticos, luego
 * los más parecidos y, con lo que sobre, por orden.
 */
function matchItems<T>(
  desired: readonly T[],
  originals: readonly T[],
  similarity: (a: T, b: T) => number,
): Array<number | undefined> {
  const result = new Array<number | undefined>(desired.length).fill(undefined);
  const used = new Set<number>();
  const pair = (j: number, i: number): void => {
    if (result[j] !== undefined || used.has(i)) return;
    result[j] = i;
    used.add(i);
  };
  desired.forEach((item, j) => {
    const i = originals.findIndex((old, k) => !used.has(k) && JSON.stringify(old) === JSON.stringify(item));
    if (i >= 0) pair(j, i);
  });
  const candidates = desired.flatMap((item, j) =>
    originals.map((old, i) => ({ j, i, score: similarity(item, old) })));
  for (const candidate of candidates.filter((c) => c.score > 0).sort((a, b) => b.score - a.score)) {
    pair(candidate.j, candidate.i);
  }
  let next = 0;
  for (let j = 0; j < desired.length; j += 1) {
    if (result[j] !== undefined) continue;
    while (used.has(next)) next += 1;
    if (next < originals.length) pair(j, next);
  }
  return result;
}

function sameType(a: Labeled | PostalAddress, b: Labeled | PostalAddress): boolean {
  return a.kind === b.kind && a.label === b.label;
}

function labeledSimilarity(a: Labeled, b: Labeled): number {
  return (a.value === b.value ? 2 : 0) + (sameType(a, b) ? 1 : 0);
}

function addressSimilarity(a: PostalAddress, b: PostalAddress): number {
  const equalParts = ADDRESS_PARTS.filter((part) => a[part] !== '' && a[part] === b[part]).length;
  return equalParts * 2 + (sameType(a, b) ? 1 : 0);
}

function buildLabeledList(desired: Labeled[], person: JsonObject, key: string): unknown[] {
  const pairs = labeledPairs(person, key);
  const matches = matchItems(desired, pairs.map((pair) => pair.entry), labeledSimilarity);
  const items: unknown[] = desired.map((entry, j) => {
    const index = matches[j];
    const original = index === undefined ? undefined : pairs[index];
    if (original === undefined) return { value: entry.value, ...writeKind(entry) };
    const item = structuredClone(original.raw);
    item['value'] = entry.value;
    if (!sameType(original.entry, entry)) Object.assign(item, writeKind(entry));
    return item;
  });
  for (const item of asArray(person[key])) {
    if (!isRecord(item) || typeof item['value'] !== 'string' || item['value'] === '') {
      items.push(structuredClone(item));
    }
  }
  return items;
}

function newAddress(entry: PostalAddress): JsonObject {
  return {
    streetAddress: entry.street,
    city: entry.city,
    region: entry.region,
    postalCode: entry.postalCode,
    country: entry.country,
    ...writeKind(entry),
  };
}

function editedAddress(entry: PostalAddress, original: { entry: PostalAddress; raw: JsonObject }): JsonObject {
  const item = structuredClone(original.raw);
  const changed = ADDRESS_PARTS.filter((part) => original.entry[part] !== entry[part]);
  if (changed.length > 0) {
    // Una dirección sin partes solo tiene formattedValue: se escriben todas para no perderla.
    const structured = ADDRESS_PARTS.some((part) => text(item[API_ADDRESS_KEYS[part]]) !== '');
    for (const part of structured ? changed : ADDRESS_PARTS) item[API_ADDRESS_KEYS[part]] = entry[part];
    delete item['formattedValue'];
  }
  if (!sameType(original.entry, entry)) Object.assign(item, writeKind(entry));
  return item;
}

function buildAddressList(desired: PostalAddress[], person: JsonObject): unknown[] {
  const pairs = addressPairs(person);
  const matches = matchItems(desired, pairs.map((pair) => pair.entry), addressSimilarity);
  const items: unknown[] = desired.map((entry, j) => {
    const index = matches[j];
    const original = index === undefined ? undefined : pairs[index];
    return original === undefined ? newAddress(entry) : editedAddress(entry, original);
  });
  for (const item of asArray(person['addresses'])) {
    if (!isRecord(item) || !hasAddressContent(item)) items.push(structuredClone(item));
  }
  return items;
}

function buildNames(fields: ContactFields, baseline: ContactFields, person: JsonObject): unknown[] {
  const hasStructured = fields.givenName !== '' || fields.familyName !== '';
  if (!hasStructured && fields.displayName === '') return [];
  const original = contactElement(person, 'names', () => true);
  const base = original !== undefined ? structuredClone(original) : {};
  delete base['displayName'];
  const givenChanged = baseline.givenName !== fields.givenName;
  const familyChanged = baseline.familyName !== fields.familyName;
  const onlyDisplay = !givenChanged && !familyChanged && baseline.displayName !== fields.displayName;
  if (hasStructured && onlyDisplay) {
    throw new SourceError('protocol',
      t('En Google el nombre visible sale del nombre y el apellido. Cambia el nombre o el apellido.'));
  }
  if (!hasStructured) {
    delete base['givenName'];
    delete base['familyName'];
    base['unstructuredName'] = fields.displayName;
    return [base];
  }
  delete base['unstructuredName'];
  if (original === undefined || givenChanged) base['givenName'] = fields.givenName;
  if (original === undefined || familyChanged) base['familyName'] = fields.familyName;
  return [base];
}

function buildNicknames(fields: ContactFields, baseline: ContactFields, person: JsonObject): unknown[] {
  const extras = extrasFor(person, 'nicknames', (item) => typeof item['value'] === 'string');
  if (fields.nickname === '') return extras.map((item) => structuredClone(item));
  const original = chosenRecord(person, 'nicknames', (item) => typeof item['value'] === 'string');
  const base = original !== undefined ? structuredClone(original) : {};
  if (original === undefined || baseline.nickname !== fields.nickname) base['value'] = fields.nickname;
  return [base, ...extras.map((item) => structuredClone(item))];
}

/** La organización cuyo contenido más se parece al que veía el usuario; sin parecido, la elegida. */
function findOrganization(seen: ContactFields, person: JsonObject): JsonObject | undefined {
  const score = (item: JsonObject): number => ORGANIZATION_KEYS
    .filter(([field, key]) => seen[field] !== '' && seen[field] === text(item[key])).length;
  let best = chosenRecord(person, 'organizations', () => true);
  for (const item of recordList(person['organizations'])) {
    if (best !== undefined && score(item) > score(best)) best = item;
  }
  return best;
}

function buildOrganizations(fields: ContactFields, edit: UserEdit, person: JsonObject): unknown[] {
  const original = findOrganization(edit.before, person);
  const base = original !== undefined ? structuredClone(original) : {};
  for (const [field, key] of ORGANIZATION_KEYS) {
    if (original === undefined) base[key] = fields[field];
    else if (edit.before[field] !== edit.after[field]) base[key] = edit.after[field];
  }
  const empty = ORGANIZATION_KEYS.every(([, key]) => text(base[key]) === '');
  const items: unknown[] = asArray(person['organizations'])
    .filter((item) => !(empty && item === original))
    .map((item) => (item === original ? base : structuredClone(item)));
  if (original === undefined && !empty) items.unshift(base);
  return items;
}

function buildBirthdays(fields: ContactFields, baseline: ContactFields, person: JsonObject): unknown[] {
  if (fields.birthday === null) return [];
  const original = chosenRecord(person, 'birthdays', hasValidDate);
  const base = original !== undefined ? structuredClone(original) : {};
  const previousDate = isRecord(base['date']) ? structuredClone(base['date']) : {};
  const date = previousDate;
  if (original === undefined || baseline.birthday === null || baseline.birthday.year !== fields.birthday.year) {
    if (fields.birthday.year === null) delete date['year'];
    else date['year'] = fields.birthday.year;
  }
  if (original === undefined || baseline.birthday === null || baseline.birthday.month !== fields.birthday.month) {
    date['month'] = fields.birthday.month;
  }
  if (original === undefined || baseline.birthday === null || baseline.birthday.day !== fields.birthday.day) {
    date['day'] = fields.birthday.day;
  }
  base['date'] = date;
  return [base];
}

function buildBiographies(fields: ContactFields, person: JsonObject): unknown[] {
  if (fields.notes === '') return [];
  const original = contactElement(person, 'biographies', (item) => typeof item['value'] === 'string');
  const base = original !== undefined ? structuredClone(original) : {};
  base['value'] = fields.notes;
  if (!('contentType' in base)) base['contentType'] = 'TEXT_PLAIN';
  return [base];
}

/** Lo que cambió el usuario: lo que veía (`before`) y lo que ha dejado (`after`). */
export interface UserEdit {
  before: ContactFields;
  after: ContactFields;
}

/** `fields` es lo que debe quedar; `baselinePerson`, la persona sobre la que se escribe. */
export function buildUpdateLists(
  fields: ContactFields,
  edit: UserEdit,
  apiFields: readonly string[],
  baselinePerson: JsonObject,
  groupNames: ReadonlyMap<string, string>,
): JsonObject {
  const baselineFields = personToContact(baselinePerson, groupNames).fields;
  const builders: Record<string, () => unknown[]> = {
    names: () => buildNames(fields, baselineFields, baselinePerson),
    nicknames: () => buildNicknames(fields, baselineFields, baselinePerson),
    organizations: () => buildOrganizations(fields, edit, baselinePerson),
    emailAddresses: () => buildLabeledList(fields.emails, baselinePerson, 'emailAddresses'),
    phoneNumbers: () => buildLabeledList(fields.phones, baselinePerson, 'phoneNumbers'),
    urls: () => buildLabeledList(fields.urls, baselinePerson, 'urls'),
    addresses: () => buildAddressList(fields.addresses, baselinePerson),
    birthdays: () => buildBirthdays(fields, baselineFields, baselinePerson),
    biographies: () => buildBiographies(fields, baselinePerson),
  };
  const result: JsonObject = {};
  for (const api of apiFields) {
    const build = builders[api];
    if (build === undefined) throw new Error(t('Campo de Google no soportado: {api}', { api }));
    result[api] = build();
  }
  return result;
}

export function buildCreateLists(fields: ContactFields): JsonObject {
  const result: JsonObject = {};
  if (fields.givenName !== '' || fields.familyName !== '') {
    result['names'] = [{ givenName: fields.givenName, familyName: fields.familyName }];
  } else if (fields.displayName !== '') {
    result['names'] = [{ unstructuredName: fields.displayName }];
  }
  if (fields.nickname !== '') result['nicknames'] = [{ value: fields.nickname }];
  if (fields.company !== '' || fields.department !== '' || fields.jobTitle !== '') {
    result['organizations'] = [{ name: fields.company, department: fields.department, title: fields.jobTitle }];
  }
  if (fields.emails.length > 0) {
    result['emailAddresses'] = fields.emails.map((entry) => ({ value: entry.value, ...writeKind(entry) }));
  }
  if (fields.phones.length > 0) {
    result['phoneNumbers'] = fields.phones.map((entry) => ({ value: entry.value, ...writeKind(entry) }));
  }
  if (fields.urls.length > 0) {
    result['urls'] = fields.urls.map((entry) => ({ value: entry.value, ...writeKind(entry) }));
  }
  if (fields.addresses.length > 0) {
    result['addresses'] = fields.addresses.map(newAddress);
  }
  if (fields.birthday !== null) {
    const date: JsonObject = { month: fields.birthday.month, day: fields.birthday.day };
    if (fields.birthday.year !== null) date['year'] = fields.birthday.year;
    result['birthdays'] = [{ date }];
  }
  if (fields.notes !== '') result['biographies'] = [{ value: fields.notes, contentType: 'TEXT_PLAIN' }];
  return result;
}

/** Cómo se leerían estos campos tras guardarlos en Google: se pasan por la escritura y la lectura. */
export function storedContactFields(fields: ContactFields): ContactFields {
  const person = buildCreateLists(fields);
  const structuredName = [fields.givenName, fields.familyName].filter((part) => part !== '').join(' ');
  person['names'] = [{
    givenName: fields.givenName,
    familyName: fields.familyName,
    displayName: structuredName || fields.displayName,
  }];
  const stored = personToContact(person, new Map()).fields;
  stored.groups = [...new Set(fields.groups)].filter((name) => name !== '');
  return stored;
}
