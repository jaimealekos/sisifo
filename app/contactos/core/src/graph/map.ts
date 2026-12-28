// Transformación entre el modelo de contactos y los recursos de Microsoft Graph.

import type {
  Capabilities,
  ContactFields,
  Labeled,
  PostalAddress,
  StoredContact,
} from '../model.ts';
import { SourceError } from '../source.ts';
import { changedFields } from '../person.ts';
import { t } from '../i18n/index.ts';

const MAX_EMAILS = 3;

export const GRAPH_CAPABILITIES: Capabilities = {
  readOnly: false,
  fields: [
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
  ],
  maxEmails: MAX_EMAILS,
  emailLabels: false,
  phoneKinds: ['home', 'work', 'mobile'],
  customLabels: false,
  birthdayWithoutYear: false,
};

type GraphObject = Record<string, unknown>;

function asObject(value: unknown): GraphObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as GraphObject)
    : null;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function stringsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item !== '');
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function readEmails(value: unknown): Labeled[] {
  if (!Array.isArray(value)) return [];
  const emails: Labeled[] = [];
  for (const item of value) {
    const record = asObject(item);
    if (record === null) continue;
    const address = textOf(record['address']);
    if (address !== '') {
      emails.push({ value: address, kind: 'other', label: null });
    }
  }
  return emails;
}

function readPhones(resource: GraphObject): Labeled[] {
  const phones: Labeled[] = [];
  for (const value of stringsOf(resource['homePhones'])) {
    phones.push({ value, kind: 'home', label: null });
  }
  for (const value of stringsOf(resource['businessPhones'])) {
    phones.push({ value, kind: 'work', label: null });
  }
  const mobile = textOf(resource['mobilePhone']);
  if (mobile !== '') {
    phones.push({ value: mobile, kind: 'mobile', label: null });
  }
  return phones;
}

function readAddress(value: unknown, kind: 'home' | 'work' | 'other'): PostalAddress | null {
  const record = asObject(value);
  if (record === null) return null;
  const address: PostalAddress = {
    street: textOf(record['street']),
    city: textOf(record['city']),
    region: textOf(record['state']),
    postalCode: textOf(record['postalCode']),
    country: textOf(record['countryOrRegion']),
    kind,
    label: null,
  };
  const empty =
    address.street === ''
    && address.city === ''
    && address.region === ''
    && address.postalCode === ''
    && address.country === '';
  return empty ? null : address;
}

function readBirthday(value: unknown): ContactFields['birthday'] {
  let written = '';
  if (typeof value === 'string') {
    written = value;
  } else {
    const record = asObject(value);
    if (record !== null) written = textOf(record['dateTime']);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(written);
  if (match === null) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

/** Convierte un recurso de Graph en un contacto del modelo. */
export function contactFromGraph(resource: unknown, raw: string): Omit<StoredContact, 'bookId'> {
  const record = asObject(resource);
  if (record === null) {
    throw new SourceError('protocol', t('Microsoft Graph devolvió un contacto ilegible; vuelve a intentarlo.'));
  }
  const id = textOf(record['id']);
  if (id === '') {
    throw new SourceError('protocol', t('Microsoft Graph devolvió un contacto sin identificador; vuelve a intentarlo.'));
  }
  const changeKey = textOf(record['changeKey']);
  const addresses: PostalAddress[] = [];
  const home = readAddress(record['homeAddress'], 'home');
  const work = readAddress(record['businessAddress'], 'work');
  const other = readAddress(record['otherAddress'], 'other');
  if (home !== null) addresses.push(home);
  if (work !== null) addresses.push(work);
  if (other !== null) addresses.push(other);
  const businessHomePage = textOf(record['businessHomePage']);
  return {
    remoteId: id,
    version: changeKey === '' ? null : changeKey,
    raw,
    fields: {
      givenName: textOf(record['givenName']),
      familyName: textOf(record['surname']),
      displayName: textOf(record['displayName']),
      nickname: textOf(record['nickName']),
      company: textOf(record['companyName']),
      department: textOf(record['department']),
      jobTitle: textOf(record['jobTitle']),
      emails: readEmails(record['emailAddresses']),
      phones: readPhones(record),
      urls: businessHomePage === ''
        ? []
        : [{ value: businessHomePage, kind: 'work', label: null }],
      addresses,
      birthday: readBirthday(record['birthday']),
      notes: textOf(record['personalNotes']),
      groups: uniqueStrings(stringsOf(record['categories'])),
    },
    photo: null,
  };
}

/** Comprueba que Graph puede guardar estos campos antes de hacer ninguna petición. */
export function validateFields(fields: ContactFields): void {
  if (fields.emails.length > MAX_EMAILS) {
    throw new SourceError(
      'protocol',
      t('Microsoft Graph admite como máximo {MAX_EMAILS} correos por contacto; quita alguno antes de guardar.', { MAX_EMAILS }),
    );
  }
  const mobiles = fields.phones.filter((phone) => phone.kind === 'mobile');
  if (mobiles.length > 1) {
    throw new SourceError(
      'protocol',
      t('Microsoft Graph solo admite un teléfono móvil por contacto; deja uno antes de guardar.'),
    );
  }
  for (const phone of fields.phones) {
    if (phone.kind !== 'home' && phone.kind !== 'work' && phone.kind !== 'mobile') {
      throw new SourceError(
        'protocol',
        t('Microsoft Graph solo admite teléfonos de casa, trabajo o móvil; cambia el tipo antes de guardar.'),
      );
    }
  }
  if (fields.urls.length > 1) {
    throw new SourceError(
      'protocol',
      t('Microsoft Graph solo admite una URL de trabajo por contacto; deja una antes de guardar.'),
    );
  }
  if (fields.urls.some((url) => url.kind !== 'work')) {
    throw new SourceError(
      'protocol',
      t('Microsoft Graph solo admite una URL de trabajo; cambia su tipo antes de guardar.'),
    );
  }
  const kinds = new Map<string, number>();
  for (const address of fields.addresses) {
    if (address.kind !== 'home' && address.kind !== 'work' && address.kind !== 'other') {
      throw new SourceError(
        'protocol',
        t('Microsoft Graph solo admite direcciones de casa, trabajo u otra; cambia el tipo antes de guardar.'),
      );
    }
    const count = (kinds.get(address.kind) ?? 0) + 1;
    if (count > 1) {
      throw new SourceError(
        'protocol',
        t('Microsoft Graph solo admite una dirección de cada tipo; deja una antes de guardar.'),
      );
    }
    kinds.set(address.kind, count);
  }
  if (fields.birthday !== null && fields.birthday.year === null) {
    throw new SourceError(
      'protocol',
      t('Microsoft Graph necesita el año del cumpleaños; complétalo antes de guardar.'),
    );
  }
}

/**
 * Para cada elemento pedido, el original del que hereda lo que el modelo no entiende. Los criterios van de
 * más a menos estricto y cada uno recorre toda la lista antes de pasar al siguiente; al final, por orden.
 */
function pairElements<W, O>(
  wanted: readonly W[],
  originals: readonly O[],
  criteria: ReadonlyArray<(item: W, original: O) => boolean>,
): Array<O | undefined> {
  const free = new Set(originals);
  const pairs: Array<O | undefined> = wanted.map(() => undefined);
  for (const matches of [...criteria, () => true]) {
    wanted.forEach((item, index) => {
      if (pairs[index] !== undefined) return;
      const found = [...free].find((original) => matches(item, original));
      if (found === undefined) return;
      free.delete(found);
      pairs[index] = found;
    });
  }
  return pairs;
}

function originalEmails(resource: GraphObject): GraphObject[] {
  const emails = resource['emailAddresses'];
  if (!Array.isArray(emails)) return [];
  return emails
    .map(asObject)
    .filter((email): email is GraphObject => email !== null && textOf(email['address']) !== '');
}

function emailValues(fields: ContactFields, originals: GraphObject[] = []): GraphObject[] {
  const wanted = fields.emails.filter((email) => email.value.trim() !== '');
  const pairs = pairElements(wanted, originals, [
    (email, original) => original['address'] === email.value,
    (email, original) => textOf(original['address']).toLowerCase() === email.value.toLowerCase(),
  ]);
  return wanted.map((email, index) => {
    const original = pairs[index];
    const item: GraphObject = { ...original, address: email.value };
    // Un nombre que solo repetía la dirección anterior no debe sobrevivir a la nueva.
    if (original !== undefined && original['address'] !== email.value && original['name'] === original['address']) {
      delete item['name'];
    }
    return item;
  });
}

function phoneValues(fields: ContactFields): { mobile: string | null; work: string[]; home: string[] } {
  const nonEmpty = fields.phones.filter((phone) => phone.value.trim() !== '');
  const mobile = nonEmpty.find((phone) => phone.kind === 'mobile');
  return {
    mobile: mobile === undefined ? null : mobile.value,
    work: nonEmpty.filter((phone) => phone.kind === 'work').map((phone) => phone.value),
    home: nonEmpty.filter((phone) => phone.kind === 'home').map((phone) => phone.value),
  };
}

function urlValue(fields: ContactFields): string | null {
  const url = fields.urls.find((entry) => entry.value.trim() !== '');
  return url === undefined ? null : url.value;
}

function graphAddress(address: PostalAddress): GraphObject {
  return {
    street: address.street,
    city: address.city,
    state: address.region,
    postalCode: address.postalCode,
    countryOrRegion: address.country,
  };
}

const ADDRESS_SLOTS = [
  ['homeAddress', 'home'],
  ['businessAddress', 'work'],
  ['otherAddress', 'other'],
] as const;

interface OriginalAddress {
  address: PostalAddress;
  record: GraphObject;
}

function originalAddresses(resource: GraphObject): OriginalAddress[] {
  const originals: OriginalAddress[] = [];
  for (const [slot, kind] of ADDRESS_SLOTS) {
    const address = readAddress(resource[slot], kind);
    const record = asObject(resource[slot]);
    if (address !== null && record !== null) originals.push({ address, record });
  }
  return originals;
}

function sameContent(a: PostalAddress, b: PostalAddress): boolean {
  return a.street === b.street
    && a.city === b.city
    && a.region === b.region
    && a.postalCode === b.postalCode
    && a.country === b.country;
}

/** Las tres direcciones de Graph; null en los huecos sin dirección. */
function addressValues(
  fields: ContactFields,
  originals: OriginalAddress[] = [],
): Record<string, GraphObject | null> {
  const wanted = ADDRESS_SLOTS.map(([, kind]) => fields.addresses.find((entry) => entry.kind === kind))
    .filter((address): address is PostalAddress => address !== undefined);
  const pairs = pairElements(wanted, originals, [
    (address, original) => address.kind === original.address.kind && sameContent(address, original.address),
    (address, original) => sameContent(address, original.address),
    (address, original) => address.kind === original.address.kind,
  ]);
  const values: Record<string, GraphObject | null> = {};
  for (const [slot, kind] of ADDRESS_SLOTS) {
    const index = wanted.findIndex((address) => address.kind === kind);
    const address = wanted[index];
    values[slot] = address === undefined ? null : { ...pairs[index]?.record, ...graphAddress(address) };
  }
  return values;
}

function birthdayValue(fields: ContactFields): { dateTime: string; timeZone: string } | null {
  const birthday = fields.birthday;
  if (birthday === null || birthday.year === null) return null;
  const month = String(birthday.month).padStart(2, '0');
  const day = String(birthday.day).padStart(2, '0');
  return {
    dateTime: `${String(birthday.year).padStart(4, '0')}-${month}-${day}T00:00:00Z`,
    timeZone: 'UTC',
  };
}

/** Cuerpo JSON para crear un contacto en Graph. */
export function graphCreateBody(fields: ContactFields): GraphObject {
  const phones = phoneValues(fields);
  const addresses = addressValues(fields);
  const birthday = birthdayValue(fields);
  const url = urlValue(fields);
  const body: GraphObject = {
    givenName: fields.givenName,
    surname: fields.familyName,
    displayName: fields.displayName,
    nickName: fields.nickname,
    companyName: fields.company,
    department: fields.department,
    jobTitle: fields.jobTitle,
    emailAddresses: emailValues(fields),
    businessPhones: phones.work,
    homePhones: phones.home,
    personalNotes: fields.notes,
    categories: uniqueStrings(fields.groups),
  };
  if (phones.mobile !== null) body['mobilePhone'] = phones.mobile;
  if (url !== null) body['businessHomePage'] = url;
  for (const [slot, address] of Object.entries(addresses)) {
    if (address !== null) body[slot] = address;
  }
  if (birthday !== null) body['birthday'] = birthday;
  return body;
}

/** Cómo quedan los campos al releer de Graph lo que se escribiría con ellos. */
export function graphStoredFields(fields: ContactFields): ContactFields {
  return contactFromGraph({ ...graphCreateBody(fields), id: 'local' }, '').fields;
}

/** Cuerpo JSON para PATCH con solo los campos cambiados. `beforeRaw` es el recurso del que se leyó `before`. */
export function graphPatchBody(
  before: ContactFields,
  after: ContactFields,
  beforeRaw: string,
): GraphObject {
  const body: GraphObject = {};
  const original = JSON.parse(beforeRaw) as GraphObject;
  for (const field of changedFields(before, after)) {
    switch (field) {
      case 'givenName':
        body['givenName'] = after.givenName;
        break;
      case 'familyName':
        body['surname'] = after.familyName;
        break;
      case 'displayName':
        body['displayName'] = after.displayName;
        break;
      case 'nickname':
        body['nickName'] = after.nickname;
        break;
      case 'company':
        body['companyName'] = after.company;
        break;
      case 'department':
        body['department'] = after.department;
        break;
      case 'jobTitle':
        body['jobTitle'] = after.jobTitle;
        break;
      case 'emails':
        body['emailAddresses'] = emailValues(after, originalEmails(original));
        break;
      case 'phones': {
        const phones = phoneValues(after);
        body['mobilePhone'] = phones.mobile;
        body['businessPhones'] = phones.work;
        body['homePhones'] = phones.home;
        break;
      }
      case 'urls':
        body['businessHomePage'] = urlValue(after);
        break;
      case 'addresses':
        Object.assign(body, addressValues(after, originalAddresses(original)));
        break;
      case 'birthday':
        body['birthday'] = birthdayValue(after);
        break;
      case 'notes':
        body['personalNotes'] = after.notes;
        break;
      case 'groups':
        body['categories'] = uniqueStrings(after.groups);
        break;
    }
  }
  return body;
}
