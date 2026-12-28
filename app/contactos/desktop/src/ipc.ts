// Canales IPC y validación de los argumentos que cruzan del renderer al proceso principal.
// No importa `electron`: se prueba con Node a secas. Mensaje de argumento inválido:
// «Petición no válida: <campo>.»

import type { ContactFields, LabelKind, Labeled, PartialDate, PostalAddress } from '@contactos/core';
import type {
  CardDavCredentials,
  ContactosSettings,
  ProviderId,
  WindowAction,
} from '@contactos/app/platform';
import { t } from './i18n/index.ts';

/** Canales renderer → main con respuesta. */
export const INVOKE_CHANNELS = [
  'getSnapshot',
  'getPhotos',
  'addCardDav',
  'addOAuth',
  'cancelOAuth',
  'reconnect',
  'removeAccount',
  'setBookVisible',
  'createContact',
  'updateContact',
  'removeContact',
  'reapplyConflict',
  'dismissConflict',
  'syncNow',
  'updateSettings',
  'importVcf',
  'takeOpenRequest',
  'importOpened',
  'exportVcf',
  'openLink',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Canales main → renderer por eventos. */
export const EVENT_CHANNELS = ['snapshot', 'command', 'maximized'] as const;

/** Acciones de ventana (send, sin respuesta). */
export const WINDOW_CHANNELS: readonly WindowAction[] = ['minimize', 'maximize', 'close'];

const CARDDAV_PROVIDERS: readonly ProviderId[] = ['icloud', 'fastmail', 'nextcloud', 'zoho', 'synology', 'carddav'];
const LABEL_KINDS: readonly LabelKind[] = ['home', 'work', 'mobile', 'other', 'custom'];
const CONTACT_KEYS = [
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
const CREDENTIALS_KEYS = ['provider', 'server', 'username', 'password'];
const LABELED_KEYS = ['value', 'kind', 'label'];
const ADDRESS_KEYS = ['street', 'city', 'region', 'postalCode', 'country', 'kind', 'label'];
const BIRTHDAY_KEYS = ['year', 'month', 'day'];

/** Error de argumento inválido, listo para mostrar. */
export function invalid(field: string): never {
  throw new Error(t('Petición no válida: {field}.', { field }));
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function onlyKeys(record: Record<string, unknown>, allowed: readonly string[], field: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) invalid(`${field}.${key}`);
  }
}

export function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') invalid(field);
  return value;
}

export function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') invalid(field);
  return value;
}

export function asStringOrNull(value: unknown, field: string): string | null {
  if (value === null) return null;
  return asString(value, field);
}

function asInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) invalid(field);
  return value;
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item) => asString(item, field));
}

function asLabelKind(value: unknown, field: string): LabelKind {
  if (!(LABEL_KINDS as readonly unknown[]).includes(value)) invalid(field);
  return value as LabelKind;
}

function asLabeled(value: unknown, field: string): Labeled {
  const record = asRecord(value, field);
  onlyKeys(record, LABELED_KEYS, field);
  return {
    value: asString(record['value'], `${field}.value`),
    kind: asLabelKind(record['kind'], `${field}.kind`),
    label: asStringOrNull(record['label'], `${field}.label`),
  };
}

function asPostalAddress(value: unknown, field: string): PostalAddress {
  const record = asRecord(value, field);
  onlyKeys(record, ADDRESS_KEYS, field);
  return {
    street: asString(record['street'], `${field}.street`),
    city: asString(record['city'], `${field}.city`),
    region: asString(record['region'], `${field}.region`),
    postalCode: asString(record['postalCode'], `${field}.postalCode`),
    country: asString(record['country'], `${field}.country`),
    kind: asLabelKind(record['kind'], `${field}.kind`),
    label: asStringOrNull(record['label'], `${field}.label`),
  };
}

function asBirthday(value: unknown, field: string): PartialDate | null {
  if (value === null) return null;
  const record = asRecord(value, field);
  onlyKeys(record, BIRTHDAY_KEYS, field);
  const year = record['year'] === null ? null : asInteger(record['year'], `${field}.year`);
  const month = asInteger(record['month'], `${field}.month`);
  const day = asInteger(record['day'], `${field}.day`);
  if (month < 1 || month > 12) invalid(`${field}.month`);
  if (day < 1 || day > 31) invalid(`${field}.day`);
  return { year, month, day };
}

function asLabeledList(value: unknown, field: string): Labeled[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item, index) => asLabeled(item, `${field}[${index}]`));
}

function asAddressList(value: unknown, field: string): PostalAddress[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item, index) => asPostalAddress(item, `${field}[${index}]`));
}

export function asContactFields(value: unknown, field: string): ContactFields {
  const record = asRecord(value, field);
  onlyKeys(record, CONTACT_KEYS, field);
  return {
    givenName: asString(record['givenName'], `${field}.givenName`),
    familyName: asString(record['familyName'], `${field}.familyName`),
    displayName: asString(record['displayName'], `${field}.displayName`),
    nickname: asString(record['nickname'], `${field}.nickname`),
    company: asString(record['company'], `${field}.company`),
    department: asString(record['department'], `${field}.department`),
    jobTitle: asString(record['jobTitle'], `${field}.jobTitle`),
    emails: asLabeledList(record['emails'], `${field}.emails`),
    phones: asLabeledList(record['phones'], `${field}.phones`),
    urls: asLabeledList(record['urls'], `${field}.urls`),
    addresses: asAddressList(record['addresses'], `${field}.addresses`),
    birthday: asBirthday(record['birthday'], `${field}.birthday`),
    notes: asString(record['notes'], `${field}.notes`),
    groups: asStringArray(record['groups'], `${field}.groups`),
  };
}

export function asCardDavCredentials(value: unknown, field: string): CardDavCredentials {
  const record = asRecord(value, field);
  onlyKeys(record, CREDENTIALS_KEYS, field);
  const provider = record['provider'];
  if (!(CARDDAV_PROVIDERS as readonly unknown[]).includes(provider)) invalid(`${field}.provider`);
  return {
    provider: provider as ProviderId,
    server: asString(record['server'], `${field}.server`),
    username: asString(record['username'], `${field}.username`),
    password: asString(record['password'], `${field}.password`),
  };
}

export function asSettingsPatch(value: unknown, field: string): Partial<ContactosSettings> {
  const record = asRecord(value, field);
  const patch: Partial<ContactosSettings> = {};
  for (const key of Object.keys(record)) {
    if (key === 'sortBy') {
      const sortBy = record['sortBy'];
      if (sortBy !== 'given' && sortBy !== 'family') invalid(`${field}.sortBy`);
      patch.sortBy = sortBy;
    } else if (key === 'googleClientId') {
      patch.googleClientId = asString(record['googleClientId'], `${field}.googleClientId`);
    } else if (key === 'googleClientSecret') {
      patch.googleClientSecret = asString(record['googleClientSecret'], `${field}.googleClientSecret`);
    } else if (key === 'microsoftClientId') {
      patch.microsoftClientId = asString(record['microsoftClientId'], `${field}.microsoftClientId`);
    } else if (key === 'portableSecrets') {
      patch.portableSecrets = asBoolean(record['portableSecrets'], `${field}.portableSecrets`);
    } else {
      invalid(`${field}.${key}`);
    }
  }
  return patch;
}

// --- Validación por canal y sobre de resultado ----------------------------

type ArgsValidator = (args: readonly unknown[]) => unknown[];

function expectArgs(
  channel: InvokeChannel,
  count: number,
  validate: (args: readonly unknown[]) => unknown[],
): ArgsValidator {
  return (args) => {
    if (args.length !== count) invalid(`${channel}.argumentos`);
    return validate(args);
  };
}

/** Valida y normaliza los argumentos de cada canal `invoke`, en el orden del contrato. */
const ARG_VALIDATORS: Record<InvokeChannel, ArgsValidator> = {
  getSnapshot: expectArgs('getSnapshot', 0, () => []),
  getPhotos: expectArgs('getPhotos', 1, (args) => [asStringArray(args[0], 'ids')]),
  addCardDav: expectArgs('addCardDav', 1, (args) => [asCardDavCredentials(args[0], 'credentials')]),
  addOAuth: expectArgs('addOAuth', 1, (args) => {
    const provider = args[0];
    if (provider !== 'google' && provider !== 'microsoft') invalid('provider');
    return [provider];
  }),
  cancelOAuth: expectArgs('cancelOAuth', 0, () => []),
  reconnect: expectArgs('reconnect', 2, (args) => [
    asString(args[0], 'accountId'),
    asStringOrNull(args[1], 'password'),
  ]),
  removeAccount: expectArgs('removeAccount', 1, (args) => [asString(args[0], 'accountId')]),
  setBookVisible: expectArgs('setBookVisible', 2, (args) => [
    asString(args[0], 'bookId'),
    asBoolean(args[1], 'visible'),
  ]),
  createContact: expectArgs('createContact', 2, (args) => [
    asString(args[0], 'bookId'),
    asContactFields(args[1], 'fields'),
  ]),
  updateContact: expectArgs('updateContact', 3, (args) => [
    asString(args[0], 'bookId'),
    asString(args[1], 'remoteId'),
    asContactFields(args[2], 'fields'),
  ]),
  removeContact: expectArgs('removeContact', 2, (args) => [
    asString(args[0], 'bookId'),
    asString(args[1], 'remoteId'),
  ]),
  reapplyConflict: expectArgs('reapplyConflict', 1, (args) => [asString(args[0], 'id')]),
  dismissConflict: expectArgs('dismissConflict', 1, (args) => [asString(args[0], 'id')]),
  syncNow: expectArgs('syncNow', 0, () => []),
  updateSettings: expectArgs('updateSettings', 1, (args) => [asSettingsPatch(args[0], 'patch')]),
  importVcf: expectArgs('importVcf', 1, (args) => [asString(args[0], 'bookId')]),
  takeOpenRequest: expectArgs('takeOpenRequest', 0, () => []),
  importOpened: expectArgs('importOpened', 2, (args) => [asString(args[0], 'id'), asString(args[1], 'bookId')]),
  exportVcf: expectArgs('exportVcf', 1, (args) => [asStringArray(args[0], 'bookIds')]),
  openLink: expectArgs('openLink', 1, (args) => [asString(args[0], 'url')]),
};

/** Valida los argumentos de un canal `invoke`; inválido → error con campo y lo esperado. */
export function validateInvokeArgs(channel: InvokeChannel, args: readonly unknown[]): unknown[] {
  return ARG_VALIDATORS[channel](args);
}

/** Respuesta correcta de un canal `invoke`. */
export interface IpcSuccess {
  readonly ok: true;
  readonly value: unknown;
}

/** Fallo de un canal `invoke`, con el mensaje ya listo para mostrar. */
export interface IpcFailure {
  readonly ok: false;
  readonly error: { readonly message: string };
}

export type IpcResult = IpcSuccess | IpcFailure;

/** Envuelve un valor devuelto por un canal `invoke`. */
export function okResult(value: unknown): IpcSuccess {
  return { ok: true, value };
}

/** Envuelve un fallo para devolverlo por un canal `invoke` (no se lanza). */
export function errorResult(error: unknown): IpcFailure {
  return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } };
}
