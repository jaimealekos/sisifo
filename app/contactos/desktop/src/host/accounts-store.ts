// Persistencia de `accounts.json` (cuentas y libretas) y `settings.json` con escritura atómica.
// El secreto de cliente de Google y las contraseñas/tokens no se guardan aquí.

import { join } from 'node:path';
import type { Capabilities, LabelKind, RemoteBook } from '@contactos/core';
import type { ContactosSettings, ProviderId } from '@contactos/app/platform';
import { loadJson, writeAtomic } from '../../../core/src/store/atomic.ts';
import { t } from '../i18n/index.ts';

export const ACCOUNTS_VERSION = 1;
export const SETTINGS_VERSION = 1;

const PROVIDERS: readonly ProviderId[] = [
  'google',
  'microsoft',
  'icloud',
  'fastmail',
  'nextcloud',
  'zoho',
  'synology',
  'carddav',
];
const LABEL_KINDS: readonly LabelKind[] = ['home', 'work', 'mobile', 'other', 'custom'];

export interface StoredAccount {
  id: string;
  provider: ProviderId;
  /** Correo o usuario. */
  label: string;
  username: string;
  /** URL normalizada en CardDAV; '' en Google y Microsoft. */
  server: string;
  /** Cuenta de la demostración: no se sincroniza nunca. */
  local?: true;
}

export interface StoredBook {
  id: string;
  accountId: string;
  remote: RemoteBook;
  visible: boolean;
}

export interface AccountsData {
  accounts: StoredAccount[];
  books: StoredBook[];
}

export interface StoredSettings {
  sortBy: 'given' | 'family';
  googleClientId: string;
  microsoftClientId: string;
  portableSecrets: boolean;
}

export function defaultStoredSettings(): StoredSettings {
  return {
    sortBy: 'given',
    googleClientId: '',
    microsoftClientId: '',
    portableSecrets: false,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function readJson(file: string): Promise<unknown> {
  const result = await loadJson(file);
  if (result.status === 'ok') return result.value;
  if (result.status === 'corrupt') {
    console.warn(t('El fichero «{file}» está dañado; se ha apartado y se usan valores por defecto.', { file }));
  }
  return null;
}

function isProvider(value: unknown): value is ProviderId {
  return typeof value === 'string' && (PROVIDERS as readonly string[]).includes(value);
}

function isCapabilities(value: unknown): value is Capabilities {
  const raw = asRecord(value);
  if (raw === null) return false;
  return typeof raw['readOnly'] === 'boolean'
    && Array.isArray(raw['fields']) && raw['fields'].every((field) => typeof field === 'string')
    && (raw['maxEmails'] === null || typeof raw['maxEmails'] === 'number')
    && typeof raw['emailLabels'] === 'boolean'
    && Array.isArray(raw['phoneKinds'])
    && raw['phoneKinds'].every((kind) => (LABEL_KINDS as readonly unknown[]).includes(kind))
    && typeof raw['customLabels'] === 'boolean'
    && typeof raw['birthdayWithoutYear'] === 'boolean';
}

function bookOf(value: unknown): StoredBook | null {
  const raw = asRecord(value);
  if (raw === null || typeof raw['id'] !== 'string' || typeof raw['accountId'] !== 'string') return null;
  if (typeof raw['visible'] !== 'boolean') return null;
  const remote = asRecord(raw['remote']);
  if (remote === null || typeof remote['remoteId'] !== 'string' || typeof remote['name'] !== 'string') return null;
  if (!isCapabilities(remote['capabilities'])) return null;
  return {
    id: raw['id'],
    accountId: raw['accountId'],
    visible: raw['visible'],
    remote: {
      remoteId: remote['remoteId'],
      name: remote['name'],
      capabilities: remote['capabilities'] as Capabilities,
    },
  };
}

function accountOf(value: unknown): StoredAccount | null {
  const raw = asRecord(value);
  if (raw === null) return null;
  if (typeof raw['id'] !== 'string' || !isProvider(raw['provider'])) return null;
  if (typeof raw['label'] !== 'string' || typeof raw['username'] !== 'string' || typeof raw['server'] !== 'string') {
    return null;
  }
  return {
    id: raw['id'],
    provider: raw['provider'],
    label: raw['label'],
    username: raw['username'],
    server: raw['server'],
    ...(raw['local'] === true ? { local: true as const } : {}),
  };
}

function normalizeAccounts(value: unknown): AccountsData {
  const raw = asRecord(value);
  const accounts = Array.isArray(raw?.['accounts'])
    ? raw['accounts'].flatMap((item) => {
      const account = accountOf(item);
      return account === null ? [] : [account];
    })
    : [];
  const uniqueAccounts: StoredAccount[] = [];
  const seenAccounts = new Set<string>();
  for (const account of accounts) {
    if (seenAccounts.has(account.id)) continue;
    seenAccounts.add(account.id);
    uniqueAccounts.push(account);
  }
  const books = Array.isArray(raw?.['books'])
    ? raw['books'].flatMap((item) => {
      const book = bookOf(item);
      return book === null || !seenAccounts.has(book.accountId) ? [] : [book];
    })
    : [];
  const uniqueBooks: StoredBook[] = [];
  const seenBooks = new Set<string>();
  for (const book of books) {
    if (seenBooks.has(book.id)) continue;
    seenBooks.add(book.id);
    uniqueBooks.push(book);
  }
  return { accounts: uniqueAccounts, books: uniqueBooks };
}

function normalizeSettings(value: unknown): StoredSettings {
  const raw = asRecord(value);
  const base = defaultStoredSettings();
  if (raw === null) return base;
  return {
    sortBy: raw['sortBy'] === 'family' ? 'family' : 'given',
    googleClientId: typeof raw['googleClientId'] === 'string' ? raw['googleClientId'] : '',
    microsoftClientId: typeof raw['microsoftClientId'] === 'string' ? raw['microsoftClientId'] : '',
    portableSecrets: typeof raw['portableSecrets'] === 'boolean' ? raw['portableSecrets'] : false,
  };
}

export class AccountsStore {
  private readonly accountsFile: string;
  private readonly settingsFile: string;

  constructor(dataDir: string) {
    this.accountsFile = join(dataDir, 'accounts.json');
    this.settingsFile = join(dataDir, 'settings.json');
  }

  async loadAccounts(): Promise<AccountsData> {
    return normalizeAccounts(await readJson(this.accountsFile));
  }

  async saveAccounts(data: AccountsData): Promise<void> {
    await writeAtomic(
      this.accountsFile,
      JSON.stringify({ version: ACCOUNTS_VERSION, accounts: data.accounts, books: data.books }, null, 2),
    );
  }

  async loadSettings(): Promise<StoredSettings> {
    return normalizeSettings(await readJson(this.settingsFile));
  }

  async saveSettings(settings: StoredSettings): Promise<void> {
    await writeAtomic(
      this.settingsFile,
      JSON.stringify({
        version: SETTINGS_VERSION,
        sortBy: settings.sortBy,
        googleClientId: settings.googleClientId,
        microsoftClientId: settings.microsoftClientId,
        portableSecrets: settings.portableSecrets,
      }, null, 2),
    );
  }
}

/** Ajustes tal como los ve la interfaz (con el secreto de cliente de Google aparte). */
export function settingsView(settings: StoredSettings, googleClientSecret: string): ContactosSettings {
  return { ...settings, googleClientSecret };
}
