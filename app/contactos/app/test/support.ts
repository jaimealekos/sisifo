// Factorías y `window.contactos` falso en memoria para las pruebas de @contactos/app.
import { emptyFields, type Capabilities, type ContactFields, type FieldName } from '@contactos/core';
import type {
  AccountView,
  BookView,
  CardDavCredentials,
  CommandName,
  ConflictView,
  ContactView,
  ContactosApi,
  ContactosSettings,
  OpenRequest,
  ProviderId,
  Snapshot,
  WindowAction,
} from '../src/platform.ts';

export const ALL_FIELDS: readonly FieldName[] = [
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

export function caps(partial: Partial<Capabilities> = {}): Capabilities {
  return {
    readOnly: false,
    fields: ALL_FIELDS,
    maxEmails: null,
    emailLabels: true,
    phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
    customLabels: true,
    birthdayWithoutYear: true,
    ...partial,
  };
}

export function graphCaps(partial: Partial<Capabilities> = {}): Capabilities {
  return caps({
    maxEmails: 3,
    emailLabels: false,
    phoneKinds: ['home', 'work', 'mobile', 'other'],
    customLabels: false,
    birthdayWithoutYear: false,
    ...partial,
  });
}

export function carddavCaps(partial: Partial<Capabilities> = {}): Capabilities {
  return caps({ maxEmails: null, emailLabels: true, ...partial });
}

export function settings(partial: Partial<ContactosSettings> = {}): ContactosSettings {
  return {
    sortBy: 'given',
    googleClientId: '',
    googleClientSecret: '',
    microsoftClientId: '',
    portableSecrets: false,
    ...partial,
  };
}

export function account(partial: Partial<AccountView> = {}): AccountView {
  return {
    id: 'acc1',
    provider: 'google',
    label: 'yo@example.com',
    state: 'idle',
    message: '',
    lastSync: null,
    ...partial,
  };
}

export function book(partial: Partial<BookView> = {}): BookView {
  return {
    id: 'book1',
    accountId: 'acc1',
    name: 'Personal',
    visible: true,
    capabilities: carddavCaps(),
    ...partial,
  };
}

export function fields(partial: Partial<ContactFields> = {}): ContactFields {
  return { ...emptyFields(), ...partial };
}

export function contact(
  bookId = 'book1',
  remoteId = 'c1',
  fieldPatch: Partial<ContactFields> = {},
  extra: Partial<Omit<ContactView, 'bookId' | 'remoteId' | 'fields'>> = {},
): ContactView {
  return {
    bookId,
    remoteId,
    fields: fields(fieldPatch),
    photo: null,
    pending: null,
    ...extra,
  };
}

export function conflict(partial: Partial<ConflictView> = {}): ConflictView {
  return { id: 'conf1', name: 'Íñigo Peña', at: 1, ...partial };
}

export function snapshot(partial: Partial<Snapshot> = {}): Snapshot {
  return {
    accounts: [account()],
    books: [book()],
    contacts: [],
    conflicts: [],
    settings: settings(),
    secretsPersist: true,
    ...partial,
  };
}

export interface FakeApi {
  api: ContactosApi;
  current(): Snapshot;
  setSnapshot(next: Snapshot): void;
  emitSnapshot(next: Snapshot): void;
  emitCommand(command: CommandName): void;
  /** Peticiones de abrir que esperan a la interfaz. */
  readonly openRequests: OpenRequest[];
  readonly openedCalls: Array<{ id: string; bookId: string }>;
  emitMaximized(maximized: boolean): void;
  /** Resuelve el permiso OAuth pendiente más antiguo. */
  finishOAuth(accountId?: string): void;
  rejectOAuth(message: string): void;
  readonly cardDavCalls: CardDavCredentials[];
  readonly oauthCalls: Array<'google' | 'microsoft'>;
  readonly cancelOAuthCount: () => number;
  readonly reconnectCalls: Array<{ accountId: string; password: string | null }>;
  readonly removeAccountCalls: string[];
  readonly setBookVisibleCalls: Array<{ bookId: string; visible: boolean }>;
  readonly createCalls: Array<{ bookId: string; fields: ContactFields }>;
  readonly updateCalls: Array<{ bookId: string; remoteId: string; fields: ContactFields }>;
  readonly removeCalls: Array<{ bookId: string; remoteId: string }>;
  readonly conflictCalls: Array<{ action: 'reapply' | 'dismiss'; id: string }>;
  readonly settingsCalls: Array<Partial<ContactosSettings>>;
  readonly openLinks: string[];
  readonly photoCalls: string[][];
  readonly windowCalls: WindowAction[];
  readonly syncCalls: () => number;
  readonly importCalls: Array<{ bookId: string }>;
  readonly exportCalls: Array<{ bookIds: string[] }>;
  setPhoto(id: string, url: string): void;
  setImportResult(result: { added: number; skipped: number } | null): void;
  setExportResult(count: number | null): void;
}

export function makeApi(initial: Snapshot = snapshot()): FakeApi {
  let current: Snapshot = initial;
  const snapshotListeners = new Set<(snapshot: Snapshot) => void>();
  const commandListeners = new Set<(command: CommandName) => void>();
  const maximizedListeners = new Set<(maximized: boolean) => void>();
  const photos = new Map<string, string>();
  const pendingOAuth: Array<{ provider: 'google' | 'microsoft'; resolve: (id: string) => void; reject: (error: Error) => void }> = [];

  const cardDavCalls: CardDavCredentials[] = [];
  const oauthCalls: Array<'google' | 'microsoft'> = [];
  const reconnectCalls: Array<{ accountId: string; password: string | null }> = [];
  const removeAccountCalls: string[] = [];
  const setBookVisibleCalls: Array<{ bookId: string; visible: boolean }> = [];
  const createCalls: Array<{ bookId: string; fields: ContactFields }> = [];
  const updateCalls: Array<{ bookId: string; remoteId: string; fields: ContactFields }> = [];
  const removeCalls: Array<{ bookId: string; remoteId: string }> = [];
  const conflictCalls: Array<{ action: 'reapply' | 'dismiss'; id: string }> = [];
  const settingsCalls: Array<Partial<ContactosSettings>> = [];
  const openLinks: string[] = [];
  const photoCalls: string[][] = [];
  const windowCalls: WindowAction[] = [];
  const importCalls: Array<{ bookId: string }> = [];
  const exportCalls: Array<{ bookIds: string[] }> = [];
  const openRequests: OpenRequest[] = [];
  const openedCalls: Array<{ id: string; bookId: string }> = [];
  let cancelOAuthCount = 0;
  let syncCount = 0;
  let importResult: { added: number; skipped: number } | null = { added: 1, skipped: 0 };
  let exportResult: number | null = 1;

  const publish = (next: Snapshot): void => {
    current = next;
    for (const listener of snapshotListeners) listener(next);
  };

  const fake: FakeApi = {
    api: null as unknown as ContactosApi,
    current: () => current,
    setSnapshot(next) {
      current = next;
    },
    emitSnapshot(next) {
      publish(next);
    },
    openRequests,
    openedCalls,
    emitCommand(command) {
      for (const listener of commandListeners) listener(command);
    },
    emitMaximized(maximized) {
      for (const listener of maximizedListeners) listener(maximized);
    },
    finishOAuth(accountId = 'new-account') {
      pendingOAuth.shift()?.resolve(accountId);
    },
    rejectOAuth(message) {
      pendingOAuth.shift()?.reject(new Error(message));
    },
    cardDavCalls,
    oauthCalls,
    cancelOAuthCount: () => cancelOAuthCount,
    reconnectCalls,
    removeAccountCalls,
    setBookVisibleCalls,
    createCalls,
    updateCalls,
    removeCalls,
    conflictCalls,
    settingsCalls,
    openLinks,
    photoCalls,
    windowCalls,
    syncCalls: () => syncCount,
    importCalls,
    exportCalls,
    setPhoto(id, url) {
      photos.set(id, url);
    },
    setImportResult(result) {
      importResult = result;
    },
    setExportResult(count) {
      exportResult = count;
    },
  };

  fake.api = {
    getSnapshot: async () => current,
    getPhotos: async (ids) => {
      photoCalls.push([...ids]);
      const out: Record<string, string> = {};
      for (const id of ids) {
        const url = photos.get(id);
        if (url !== undefined) out[id] = url;
      }
      return out;
    },
    addCardDav: async (credentials) => {
      cardDavCalls.push(credentials);
      const id = 'new-account';
      publish({
        ...current,
        accounts: [...current.accounts, account({ id, provider: credentials.provider, label: credentials.username })],
        books: [...current.books, book({ id: 'new-book', accountId: id, name: credentials.provider })],
      });
      return id;
    },
    addOAuth: (provider) => {
      oauthCalls.push(provider);
      return new Promise<string>((resolve, reject) => {
        pendingOAuth.push({ provider, resolve, reject });
      });
    },
    cancelOAuth: async () => {
      cancelOAuthCount += 1;
    },
    reconnect: async (accountId, password) => {
      reconnectCalls.push({ accountId, password });
    },
    removeAccount: async (accountId) => {
      removeAccountCalls.push(accountId);
    },
    setBookVisible: async (bookId, visible) => {
      setBookVisibleCalls.push({ bookId, visible });
      publish({ ...current, books: current.books.map((b) => (b.id === bookId ? { ...b, visible } : b)) });
    },
    createContact: async (bookId, contactFields) => {
      createCalls.push({ bookId, fields: contactFields });
      const remoteId = `new-${createCalls.length}`;
      publish({
        ...current,
        contacts: [...current.contacts, contact(bookId, remoteId, contactFields)],
      });
      return remoteId;
    },
    updateContact: async (bookId, remoteId, contactFields) => {
      updateCalls.push({ bookId, remoteId, fields: contactFields });
      publish({
        ...current,
        contacts: current.contacts.map((c) =>
          c.bookId === bookId && c.remoteId === remoteId ? { ...c, fields: contactFields, pending: null } : c,
        ),
      });
    },
    removeContact: async (bookId, remoteId) => {
      removeCalls.push({ bookId, remoteId });
      publish({
        ...current,
        contacts: current.contacts.filter((c) => !(c.bookId === bookId && c.remoteId === remoteId)),
      });
    },
    reapplyConflict: async (id) => {
      conflictCalls.push({ action: 'reapply', id });
      publish({ ...current, conflicts: current.conflicts.filter((c) => c.id !== id) });
    },
    dismissConflict: async (id) => {
      conflictCalls.push({ action: 'dismiss', id });
      publish({ ...current, conflicts: current.conflicts.filter((c) => c.id !== id) });
    },
    syncNow: async () => {
      syncCount += 1;
    },
    updateSettings: async (patch) => {
      settingsCalls.push(patch);
      publish({ ...current, settings: { ...current.settings, ...patch } });
    },
    importVcf: async (bookId) => {
      importCalls.push({ bookId });
      return importResult;
    },
    takeOpenRequest: async () => openRequests.shift() ?? null,
    importOpened: async (id, bookId) => {
      openedCalls.push({ id, bookId });
      return { added: 1, skipped: 0 };
    },
    exportVcf: async (bookIds) => {
      exportCalls.push({ bookIds });
      return exportResult;
    },
    openLink: async (url) => {
      openLinks.push(url);
    },
    onSnapshot: (callback) => {
      snapshotListeners.add(callback);
      return () => {
        snapshotListeners.delete(callback);
      };
    },
    onCommand: (callback) => {
      commandListeners.add(callback);
      return () => {
        commandListeners.delete(callback);
      };
    },
    onMaximizedChange: (callback) => {
      maximizedListeners.add(callback);
      return () => {
        maximizedListeners.delete(callback);
      };
    },
    windowControl: (action) => {
      windowCalls.push(action);
    },
  };

  return fake;
}

export function providerId(id: ProviderId = 'google'): ProviderId {
  return id;
}
