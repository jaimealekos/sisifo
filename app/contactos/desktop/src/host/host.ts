// Servicios del proceso principal de Contactos: cuentas y libretas, secretos, sincronización,
// snapshot, OAuth por loopback, import/export de vCard y la implementación de `ContactosApi`
// (todas las funciones salvo las de ventana y los eventos del renderer).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  SourceError,
  buildAuthUrl,
  createPkce,
  emptyFields,
  exchangeCode,
  matches,
  parseRedirect,
  sortKey,
  visibleName,
} from '@contactos/core';
import type {
  ContactFields,
  HttpFn,
  OAuthClient,
  OAuthProvider,
  OAuthTokens,
  RemoteBook,
  StoredContact,
} from '@contactos/core';
import { ContactStore } from '@contactos/core/node';
import type { BookConfig, PendingOp } from '@contactos/core/node';
import type {
  AccountState,
  AccountView,
  BookView,
  CardDavCredentials,
  ConflictView,
  ContactView,
  ContactosApi,
  ContactosSettings,
  OpenRequest,
  ProviderId,
  Snapshot,
} from '@contactos/app/platform';
import { startLoopback } from '@memento/desktop/host/loopback';
import type { LoopbackSession } from '@memento/desktop/host/loopback';
import { Secrets } from '@memento/desktop/host/secrets';
import type { HostCrypto } from '@memento/desktop/host/secrets';
import type { SearchResult } from '../suite-contract.ts';
import { t } from '../i18n/index.ts';
import { AccountsStore, settingsView } from './accounts-store.ts';
import type { AccountsData, StoredAccount, StoredBook, StoredSettings } from './accounts-store.ts';
import { Credentials, cardDavSourceFor } from './credentials.ts';
import { PhotoStore } from './photos.ts';
import { buildVcf, parseVcf, sameContactFields } from './vcf.ts';
import type { ParsedVcf } from './vcf.ts';

const APP_NAME = 'Contactos';
const GOOGLE_CLIENT_SECRET_KEY = 'settings:googleClientSecret';

/** Margen mínimo entre snapshots enviados a la interfaz. */
export const SNAPSHOT_MIN_MS = 100;
/** Retraso de la sincronización tras un cambio local. */
export const SYNC_DELAY_MS = 2_000;
/** Sincronización periódica. */
export const SYNC_INTERVAL_MS = 15 * 60_000;
/** Antigüedad mínima de la última sincronización para relanzarla al recuperar el foco. */
export const FOCUS_MIN_MS = 5 * 60_000;
const STOP_WAIT_MS = 5_000;

const CARDDAV_PROVIDERS: readonly ProviderId[] = ['icloud', 'fastmail', 'nextcloud', 'zoho', 'synology', 'carddav'];
const CARDDAV_PRESETS: Partial<Record<ProviderId, string>> = {
  icloud: 'https://contacts.icloud.com/',
  fastmail: 'https://carddav.fastmail.com/',
  zoho: 'https://contacts.zoho.com/',
};

export interface HostEnv {
  dataDir: string;
  http: HttpFn;
  crypto: HostCrypto;
  openExternal(url: string): Promise<void>;
  pickOpenVcf(): Promise<string | null>;
  pickSaveVcf(defaultName: string): Promise<string | null>;
  now(): number;
  random(bytes: number): Uint8Array;
  fetchPhoto(url: string, signal: AbortSignal): Promise<{ type: string; bytes: Uint8Array }>;
}

/** Funciones de `ContactosApi` que implementa el host (ventana y eventos quedan fuera). */
export type HostApi = Omit<
  ContactosApi,
  'onSnapshot' | 'onCommand' | 'onMaximizedChange' | 'windowControl'
>;

/** Snapshot interno con el total de cambios pendientes de todas las libretas (también ocultas). */
export interface HostSnapshot extends Snapshot {
  pendingCount: number;
}

interface AccountRuntimeState {
  state: AccountState;
  message: string;
  lastSync: number | null;
}

interface OAuthFlow {
  accountId: string | null;
  cancelled: boolean;
  session: LoopbackSession | null;
  cancel(): Promise<void>;
}

function hexOf(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cloneRemote(remote: RemoteBook): RemoteBook {
  return {
    remoteId: remote.remoteId,
    name: remote.name,
    capabilities: {
      readOnly: remote.capabilities.readOnly,
      fields: [...remote.capabilities.fields],
      maxEmails: remote.capabilities.maxEmails,
      emailLabels: remote.capabilities.emailLabels,
      phoneKinds: [...remote.capabilities.phoneKinds],
      customLabels: remote.capabilities.customLabels,
      birthdayWithoutYear: remote.capabilities.birthdayWithoutYear,
    },
  };
}

function sameRemote(a: RemoteBook, b: RemoteBook): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Normaliza la URL de un servidor CardDAV según el proveedor. */
export function normalizeCardDavServer(provider: ProviderId, raw: string): string {
  const preset = CARDDAV_PRESETS[provider];
  if (preset !== undefined) return preset;
  let value = raw.trim();
  if (value === '') throw new Error(t('Escribe la dirección del servidor CardDAV.'));
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(t('La dirección del servidor no es válida. Escríbela como https://servidor/ruta.'));
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(t('La dirección del servidor debe usar https (o http solo con localhost).'));
  }
  if (url.protocol === 'http:' && url.hostname.toLowerCase() !== 'localhost') {
    throw new Error(t('La dirección del servidor solo puede usar http con localhost.'));
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(t('La dirección del servidor no puede incluir usuario ni contraseña.'));
  }
  url.hash = '';
  if (provider === 'nextcloud') {
    let pathname = url.pathname.replace(/\/+$/, '');
    if (!pathname.endsWith('/remote.php/dav')) {
      const index = pathname.indexOf('/remote.php/dav');
      pathname = index === -1 ? `${pathname}/remote.php/dav` : pathname.slice(0, index + '/remote.php/dav'.length);
    }
    url.pathname = `${pathname}/`;
  } else if (!url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}/`;
  }
  return url.toString();
}

function isCardDavProvider(provider: ProviderId): boolean {
  return (CARDDAV_PROVIDERS as readonly string[]).includes(provider);
}

export class Host {
  readonly api: HostApi;
  readonly #env: HostEnv;
  readonly #accountsStore: AccountsStore;
  #data: AccountsData;
  #settings: StoredSettings;
  readonly #secrets: Secrets;
  readonly #store: ContactStore;
  readonly #photos: PhotoStore;
  readonly #credentials: Credentials;
  readonly #newId: () => string;
  readonly #listeners = new Set<(snapshot: HostSnapshot) => void>();
  readonly #accountStates = new Map<string, AccountRuntimeState>();
  readonly #needsAuth = new Set<string>();
  readonly #rateLimitedUntil = new Map<string, number>();
  readonly #rateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #removing = new Set<string>();
  readonly #accountRuns = new Map<string, Promise<void>>();
  readonly #reconnectRuns = new Map<string, Promise<void>>();
  readonly #bookLocks = new Map<string, Promise<void>>();
  #round: Promise<void> | null = null;
  #rerun = false;
  #photoLoop: Promise<void> | null = null;
  #photoRerun = false;
  #started = false;
  #stopped = false;
  #syncTimer: ReturnType<typeof setInterval> | null = null;
  #soonTimer: ReturnType<typeof setTimeout> | null = null;
  #lastSyncAt: number | null = null;
  #emitTimer: ReturnType<typeof setTimeout> | null = null;
  #lastEmit: number | null = null;
  #oauthFlow: OAuthFlow | null = null;
  /** Lo que la suite ha pedido abrir, hasta que la interfaz lo recoge. */
  readonly #openRequests: OpenRequest[] = [];
  /** Contactos de los `.vcf` abiertos desde Windows y aún sin importar. */
  readonly #openedCards = new Map<string, ParsedVcf>();

  private constructor(
    env: HostEnv,
    accountsStore: AccountsStore,
    data: AccountsData,
    settings: StoredSettings,
    secrets: Secrets,
    store: ContactStore,
    photos: PhotoStore,
    newId: () => string,
  ) {
    this.#env = env;
    this.#accountsStore = accountsStore;
    this.#data = data;
    this.#settings = settings;
    this.#secrets = secrets;
    this.#store = store;
    this.#photos = photos;
    this.#newId = newId;
    this.#credentials = new Credentials({
      http: env.http,
      secrets,
      config: () => ({
        googleClientId: this.#settings.googleClientId,
        googleClientSecret: secrets.get(GOOGLE_CLIENT_SECRET_KEY) ?? '',
        microsoftClientId: this.#settings.microsoftClientId,
      }),
      now: () => env.now(),
      random: (bytes) => env.random(bytes),
    });
    for (const account of data.accounts) {
      this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    }
    this.api = this.#buildApi();
  }

  static async create(env: HostEnv): Promise<Host> {
    await mkdir(env.dataDir, { recursive: true });
    const accountsStore = new AccountsStore(env.dataDir);
    const data = await accountsStore.loadAccounts();
    const settings = await accountsStore.loadSettings();
    const secrets = await Secrets.open(join(env.dataDir, 'secrets.json'), env.crypto);
    // Manda la presencia de `secrets.key`, no lo que diga `settings.json`.
    settings.portableSecrets = env.crypto.portable();
    const newId = (): string => hexOf(env.random(16));
    const store = await ContactStore.open(join(env.dataDir, 'store'), newId, () => env.now());
    const photos = await PhotoStore.open(join(env.dataDir, 'photos'), env.fetchPhoto);
    return new Host(env, accountsStore, data, settings, secrets, store, photos, newId);
  }

  onSnapshot(cb: (snapshot: HostSnapshot) => void): () => void {
    this.#listeners.add(cb);
    return () => {
      this.#listeners.delete(cb);
    };
  }

  /** Primera sincronización y temporizador de cada 15 minutos. */
  start(): void {
    if (this.#started || this.#stopped) return;
    this.#started = true;
    this.#armSyncTimer();
    void this.#requestSync();
  }

  /** Para temporizadores, cancela OAuth y espera a la ronda en curso (máx. 5 s). */
  async stop(): Promise<void> {
    this.#stopped = true;
    this.#started = false;
    this.#rerun = false;
    if (this.#syncTimer !== null) {
      clearInterval(this.#syncTimer);
      this.#syncTimer = null;
    }
    if (this.#soonTimer !== null) {
      clearTimeout(this.#soonTimer);
      this.#soonTimer = null;
    }
    if (this.#emitTimer !== null) {
      clearTimeout(this.#emitTimer);
      this.#emitTimer = null;
    }
    for (const timer of this.#rateTimers.values()) clearTimeout(timer);
    this.#rateTimers.clear();
    await this.#cancelOAuth();
    const pending: Promise<void>[] = [];
    if (this.#round !== null) pending.push(this.#round);
    if (this.#photoLoop !== null) pending.push(this.#photoLoop);
    for (const run of this.#accountRuns.values()) pending.push(run);
    if (pending.length > 0) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, STOP_WAIT_MS);
      });
      try {
        await Promise.race([Promise.allSettled(pending).then(() => undefined), timeout]);
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
  }

  /** Sincroniza si la última fue hace más de 5 minutos. */
  windowFocused(): void {
    if (this.#stopped) return;
    if (this.#lastSyncAt === null || this.#env.now() - this.#lastSyncAt > FOCUS_MIN_MS) {
      void this.#requestSync();
    }
  }

  // --- Búsqueda de la suite y abrir desde Windows ------------------------

  /** Contactos de las libretas visibles que cumplen la consulta; primero los que coinciden en el nombre. */
  search(query: string, limit: number): SearchResult[] {
    if (query.trim() === '') return [];
    const visible = this.#data.books.filter((book) => book.visible).map((book) => book.id);
    const named = (contact: StoredContact): number =>
      matches({ ...emptyFields(), displayName: visibleName(contact.fields) }, query) ? 0 : 1;
    return this.#store.contacts(visible)
      .filter((contact) => matches(contact.fields, query))
      .map((contact) => ({ contact, rank: named(contact), key: sortKey(contact.fields, this.#settings.sortBy) }))
      .sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key, 'es', { sensitivity: 'base' }))
      .slice(0, limit)
      .map(({ contact }) => ({
        id: JSON.stringify([contact.bookId, contact.remoteId]),
        title: visibleName(contact.fields) || t('Sin nombre'),
        detail: [contact.fields.company, contact.fields.emails[0]?.value, contact.fields.phones[0]?.value]
          .map((part) => part?.trim() ?? '').filter((part) => part !== '').slice(0, 2).join(' · '),
      }));
  }

  /** Apunta un resultado de `search` para que la interfaz lo enseñe. */
  requestContact(id: string): void {
    const ref: unknown = JSON.parse(id);
    if (!Array.isArray(ref) || typeof ref[0] !== 'string' || typeof ref[1] !== 'string') {
      throw new Error(t('El contacto ya no existe.'));
    }
    this.#openRequests.push({ type: 'contact', bookId: ref[0], remoteId: ref[1] });
  }

  /** Lee un `.vcf` y lo apunta para que la interfaz pregunte dónde importarlo; no guarda nada. */
  async requestVcf(file: string): Promise<void> {
    const name = basename(file);
    const parsed = await this.#readVcf(file);
    if (parsed.cards.length === 0) throw new Error(t('«{name}» no contiene contactos.', { name }));
    if (!this.#data.books.some((book) => !book.remote.capabilities.readOnly)) {
      throw new Error(t('Para importar «{name}», añade antes una cuenta a Contactos.', { name }));
    }
    const id = this.#newId();
    this.#openedCards.set(id, parsed);
    this.#openRequests.push({
      type: 'vcf',
      id,
      file: name,
      names: parsed.cards.map((fields) => visibleName(fields)),
      skipped: parsed.skipped,
    });
  }

  // --- API ---------------------------------------------------------------

  #buildApi(): HostApi {
    return {
      getSnapshot: async () => this.#snapshot(),
      getPhotos: async (ids: string[]) => this.#photos.data(ids),
      addCardDav: async (credentials: CardDavCredentials) => this.#addCardDav(credentials),
      addOAuth: async (provider: 'google' | 'microsoft') => this.#addOAuth(provider),
      cancelOAuth: async () => {
        await this.#cancelOAuth();
      },
      reconnect: async (accountId: string, password: string | null) => this.#reconnect(accountId, password),
      removeAccount: async (accountId: string) => this.#removeAccount(accountId),
      setBookVisible: async (bookId: string, visible: boolean) => this.#setBookVisible(bookId, visible),
      createContact: async (bookId: string, fields: ContactFields) => this.#createContact(bookId, fields),
      updateContact: async (bookId: string, remoteId: string, fields: ContactFields) =>
        this.#updateContact(bookId, remoteId, fields),
      removeContact: async (bookId: string, remoteId: string) => this.#removeContact(bookId, remoteId),
      reapplyConflict: async (id: string) => this.#reapplyConflict(id),
      dismissConflict: async (id: string) => this.#dismissConflict(id),
      syncNow: async () => {
        await this.#requestSync();
      },
      updateSettings: async (patch: Partial<ContactosSettings>) => this.#updateSettings(patch),
      importVcf: async (bookId: string) => this.#importVcf(bookId),
      takeOpenRequest: async () => this.#openRequests.shift() ?? null,
      importOpened: async (id: string, bookId: string) => this.#importOpened(id, bookId),
      exportVcf: async (bookIds: string[]) => this.#exportVcf(bookIds),
      openLink: async (url: string) => this.#openLink(url),
    };
  }

  #snapshot(): HostSnapshot {
    const visibleIds = this.#data.books.filter((book) => book.visible).map((book) => book.id);
    const contacts = this.#store.contacts(visibleIds);
    const localAccounts = new Set(this.#data.accounts.filter((account) => account.local === true).map((account) => account.id));
    const localBooks = new Set(this.#data.books.filter((book) => localAccounts.has(book.accountId)).map((book) => book.id));
    const pendingOps = this.#store.pending().filter((op) => !localBooks.has(op.bookId));
    const pendingByTarget = new Map<string, PendingOp>();
    for (const op of pendingOps) {
      const target = op.kind === 'create' ? op.localId : op.remoteId;
      const key = `${op.bookId}\u0000${target}`;
      const previous = pendingByTarget.get(key);
      if (previous === undefined || (previous.kind !== 'create' && previous.lastError === null && op.lastError !== null)) {
        pendingByTarget.set(key, op);
      }
    }
    const contactViews: ContactView[] = contacts.map((contact) => {
      const op = pendingByTarget.get(`${contact.bookId}\u0000${contact.remoteId}`);
      let pending: ContactView['pending'] = null;
      if (op !== undefined) {
        pending = op.lastError === null
          ? { state: 'waiting' }
          : { state: 'failed', message: op.lastError };
      }
      return {
        bookId: contact.bookId,
        remoteId: contact.remoteId,
        fields: contact.fields,
        photo: this.#photos.idOf(contact.photo),
        pending,
      };
    });
    const accounts: AccountView[] = this.#data.accounts.map((account) => {
      const state = this.#accountStates.get(account.id) ?? { state: 'idle', message: '', lastSync: null };
      return {
        id: account.id,
        provider: account.provider,
        label: account.label,
        state: state.state,
        message: state.message,
        lastSync: state.lastSync,
      };
    });
    const books: BookView[] = this.#data.books.map((book) => ({
      id: book.id,
      accountId: book.accountId,
      name: book.remote.name,
      visible: book.visible,
      capabilities: book.remote.capabilities,
    }));
    const conflicts: ConflictView[] = this.#store.conflicts().map((conflict) => ({
      id: conflict.id,
      name: conflict.name,
      at: conflict.at,
    }));
    const settings: ContactosSettings = settingsView(
      this.#settings,
      this.#secrets.get(GOOGLE_CLIENT_SECRET_KEY) ?? '',
    );
    return {
      accounts,
      books,
      contacts: contactViews,
      conflicts,
      settings,
      secretsPersist: this.#secrets.available(),
      pendingCount: pendingOps.length,
    };
  }


  // --- Cuentas -----------------------------------------------------------

  async #addCardDav(credentials: CardDavCredentials): Promise<string> {
    if (!isCardDavProvider(credentials.provider)) {
      throw new Error(t('Proveedor CardDAV no válido.'));
    }
    const username = credentials.username.trim();
    if (username === '') throw new Error(t('Escribe el usuario de la cuenta.'));
    if (credentials.password === '') throw new Error(t('Escribe la contraseña de la cuenta.'));
    const server = normalizeCardDavServer(credentials.provider, credentials.server);
    // Se comprueba el acceso antes de guardar cualquier cosa.
    const probe = cardDavSourceFor(
      this.#env.http,
      server,
      username,
      credentials.password,
      (bytes) => this.#env.random(bytes),
    );
    const remoteBooks = await probe.listBooks();

    const existing = this.#data.accounts.find(
      (account) => account.provider === credentials.provider
        && account.username === username
        && account.server === server,
    );
    let account: StoredAccount;
    if (existing !== undefined) {
      account = existing;
      account.label = username;
    } else {
      account = {
        id: this.#newId(),
        provider: credentials.provider,
        label: username,
        username,
        server,
      };
      this.#data.accounts.push(account);
      this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    }
    await this.#reconcileBooks(account.id, remoteBooks);
    await this.#secrets.set(account.id, credentials.password);
    this.#credentials.forget(account.id);
    this.#needsAuth.delete(account.id);
    this.#clearRateLimit(account.id);
    this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    await this.#saveAccounts();
    this.#emit();
    await this.#syncAccount(account.id);
    this.#schedulePhotos();
    return account.id;
  }

  async #addOAuth(provider: OAuthProvider): Promise<string> {
    const tokens = await this.#runOAuth(provider, null);
    const fallback = provider === 'google' ? 'Google' : 'Microsoft';
    const email = tokens.email?.trim() ?? '';
    const known = email !== '';
    const username = known ? email : '';
    const label = known ? email : fallback;
    const existing = known
      ? this.#data.accounts.find(
        (account) => account.provider === provider
          && account.username.trim().toLowerCase() === email.toLowerCase()
          && account.server === '',
      )
      : undefined;
    let account: StoredAccount;
    if (existing !== undefined) {
      account = existing;
      account.username = email;
      account.label = label;
    } else {
      account = {
        id: this.#newId(),
        provider,
        label,
        username,
        server: '',
      };
      this.#data.accounts.push(account);
      this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    }
    await this.#secrets.set(account.id, JSON.stringify(tokens));
    this.#credentials.forget(account.id);
    this.#needsAuth.delete(account.id);
    this.#clearRateLimit(account.id);
    this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    await this.#saveAccounts();
    this.#emit();
    await this.#syncAccount(account.id);
    this.#schedulePhotos();
    return account.id;
  }

  async #runOAuth(provider: OAuthProvider, accountId: string | null): Promise<OAuthTokens> {
    const clientId = provider === 'google' ? this.#settings.googleClientId : this.#settings.microsoftClientId;
    const clientSecret = provider === 'google' ? (this.#secrets.get(GOOGLE_CLIENT_SECRET_KEY) ?? '') : '';
    const client: OAuthClient = {
      provider,
      clientId,
      clientSecret: clientSecret === '' ? null : clientSecret,
    };
    let rejectCancel!: (error: Error) => void;
    const cancelled = new Promise<never>((_, reject) => {
      rejectCancel = reject;
    });
    void cancelled.catch(() => {});
    let finishFlow!: () => void;
    const done = new Promise<void>((resolve) => {
      finishFlow = resolve;
    });
    const flow: OAuthFlow = {
      accountId,
      cancelled: false,
      session: null,
      cancel: async () => {
        if (!flow.cancelled) {
          flow.cancelled = true;
          rejectCancel(new Error(t('Se canceló el acceso; vuelve a intentarlo.')));
          if (flow.session !== null) await flow.session.close();
        }
        await done;
      },
    };
    const previous = this.#oauthFlow;
    this.#oauthFlow = flow;
    let session: LoopbackSession | null = null;
    try {
      if (previous !== null) await previous.cancel();
      const sessionPromise = startLoopback(undefined, APP_NAME);
      void sessionPromise.then(
        (late) => {
          if (flow.cancelled && late !== flow.session) void late.close();
        },
        () => {},
      );
      session = await Promise.race([sessionPromise, cancelled]);
      flow.session = session;
      const pkce = await Promise.race([
        createPkce((bytes) => this.#env.random(bytes)),
        cancelled,
      ]);
      const state = hexOf(this.#env.random(16));
      const port = new URL(session.redirectUri).port;
      const redirectUri = provider === 'microsoft'
        ? `http://localhost:${port}/oauth`
        : session.redirectUri;
      const url = buildAuthUrl(client, redirectUri, pkce.challenge, state);
      await Promise.race([this.#env.openExternal(url), cancelled]);
      const received = await Promise.race([session.result, cancelled]);
      const code = parseRedirect(received, state, provider);
      return await Promise.race([
        exchangeCode(this.#env.http, client, code, pkce.verifier, redirectUri, this.#env.now()),
        cancelled,
      ]);
    } finally {
      if (session !== null) await session.close();
      if (this.#oauthFlow === flow) this.#oauthFlow = null;
      finishFlow();
    }
  }

  async #cancelOAuth(): Promise<void> {
    const flow = this.#oauthFlow;
    if (flow === null) return;
    await flow.cancel();
  }

  #reconnect(accountId: string, password: string | null): Promise<void> {
    const previous = this.#reconnectRuns.get(accountId) ?? Promise.resolve();
    const run = previous.then(() => this.#doReconnect(accountId, password));
    const tail = run.catch(() => {});
    this.#reconnectRuns.set(accountId, tail);
    void tail.then(() => {
      if (this.#reconnectRuns.get(accountId) === tail) this.#reconnectRuns.delete(accountId);
    });
    return run;
  }

  async #doReconnect(accountId: string, password: string | null): Promise<void> {
    const account = this.#findAccount(accountId);
    if (account === undefined || this.#removing.has(accountId)) throw new Error(t('La cuenta ya no existe.'));
    if (account.provider === 'google' || account.provider === 'microsoft') {
      const tokens = await this.#runOAuth(account.provider, account.id);
      if (this.#findAccount(accountId) === undefined || this.#removing.has(accountId)) {
        throw new Error(t('La cuenta ya no existe.'));
      }
      const email = tokens.email?.trim() ?? '';
      const known = account.username.trim();
      if (email === '' || known === '') {
        throw new Error(t('No se pudo confirmar la identidad de la cuenta; vuelve a intentarlo.'));
      }
      if (email.toLowerCase() !== known.toLowerCase()) {
        throw new Error(t('La cuenta con la que has entrado no coincide con la que quieres reconectar.'));
      }
      account.username = email;
      account.label = email;
      await this.#secrets.set(account.id, JSON.stringify(tokens));
      this.#credentials.forget(account.id);
      this.#needsAuth.delete(account.id);
      this.#clearRateLimit(account.id);
      this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
      await this.#saveAccounts();
      this.#emit();
      await this.#syncAccount(account.id);
      this.#schedulePhotos();
      return;
    }
    if (password === null) throw new Error(t('Escribe la contraseña de la cuenta.'));
    await this.#secrets.set(account.id, password);
    this.#credentials.forget(account.id);
    this.#needsAuth.delete(account.id);
    this.#clearRateLimit(account.id);
    this.#accountStates.set(account.id, { state: 'idle', message: '', lastSync: null });
    this.#emit();
    await this.#syncAccount(account.id);
    this.#schedulePhotos();
  }

  async #removeAccount(accountId: string): Promise<void> {
    const account = this.#findAccount(accountId);
    if (account === undefined) return;
    this.#removing.add(accountId);
    this.#clearRateLimit(accountId);
    if (this.#soonTimer !== null) {
      clearTimeout(this.#soonTimer);
      this.#soonTimer = null;
    }
    try {
      const flow = this.#oauthFlow;
      if (flow !== null && flow.accountId === accountId) await this.#cancelOAuth();
      for (;;) {
        const current = this.#reconnectRuns.get(accountId);
        if (current === undefined) break;
        await current.catch(() => {});
        if (this.#reconnectRuns.get(accountId) === current) break;
      }
      for (;;) {
        const current = this.#accountRuns.get(accountId);
        if (current === undefined) break;
        await current.catch(() => {});
        if (this.#accountRuns.get(accountId) === current) break;
      }
      const books = this.#data.books.filter((book) => book.accountId === accountId);
      for (const book of books) {
        await this.#withBookLock(book.id, async () => {
          await this.#store.removeBook(book.id);
          this.#data.books = this.#data.books.filter((item) => item.id !== book.id);
        });
      }
      this.#data.accounts = this.#data.accounts.filter((item) => item.id !== accountId);
      await this.#saveAccounts();
      await this.#secrets.remove(accountId);
      this.#credentials.forget(accountId);
      this.#needsAuth.delete(accountId);
      this.#rateLimitedUntil.delete(accountId);
      this.#accountStates.delete(accountId);
      this.#emit();
      await this.#photos.prune(() => this.#photoSources());
    } finally {
      this.#removing.delete(accountId);
      // Quitar la cuenta corta la descarga en curso: se retoma con las demás.
      this.#schedulePhotos();
    }
  }

  async #setBookVisible(bookId: string, visible: boolean): Promise<void> {
    const book = this.#findBook(bookId);
    if (book === undefined) throw new Error(t('No existe la libreta «{id}».', { id: bookId }));
    if (book.visible === visible) return;
    book.visible = visible;
    await this.#saveAccounts();
    this.#emit();
  }

  // --- Contactos y conflictos --------------------------------------------

  #editableBook(bookId: string): StoredBook {
    const book = this.#findBook(bookId);
    if (book === undefined) throw new Error(t('No existe la libreta «{id}».', { id: bookId }));
    if (this.#findAccount(book.accountId) === undefined || this.#removing.has(book.accountId)) {
      throw new Error(t('La cuenta ya no existe.'));
    }
    if (book.remote.capabilities.readOnly) throw new Error(t('La libreta es de solo lectura.'));
    return book;
  }

  async #createContact(bookId: string, fields: ContactFields): Promise<string> {
    return this.#withBookLock(bookId, async () => {
      this.#editableBook(bookId);
      const localId = await this.#store.create(bookId, fields);
      this.#emit();
      this.#scheduleSoon();
      return localId;
    });
  }

  async #updateContact(bookId: string, remoteId: string, fields: ContactFields): Promise<void> {
    await this.#withBookLock(bookId, async () => {
      this.#editableBook(bookId);
      await this.#store.update(bookId, remoteId, fields);
      this.#emit();
      this.#scheduleSoon();
    });
  }

  async #removeContact(bookId: string, remoteId: string): Promise<void> {
    await this.#withBookLock(bookId, async () => {
      this.#editableBook(bookId);
      await this.#store.remove(bookId, remoteId);
      this.#emit();
      this.#scheduleSoon();
    });
  }

  async #reapplyConflict(id: string): Promise<void> {
    const conflict = this.#store.conflicts().find((item) => item.id === id);
    if (conflict === undefined) {
      await this.#store.reapplyConflict(id);
      return;
    }
    await this.#withBookLock(conflict.bookId, async () => {
      if (this.#findBook(conflict.bookId) !== undefined) this.#editableBook(conflict.bookId);
      await this.#store.reapplyConflict(id);
      this.#emit();
      this.#scheduleSoon();
    });
  }

  async #dismissConflict(id: string): Promise<void> {
    await this.#store.dismissConflict(id);
    this.#emit();
  }

  async #updateSettings(patch: Partial<ContactosSettings>): Promise<void> {
    const next: StoredSettings = { ...this.#settings };
    if (patch.sortBy !== undefined) {
      if (patch.sortBy !== 'given' && patch.sortBy !== 'family') {
        throw new Error(t('Valor no válido para el orden de los contactos.'));
      }
      next.sortBy = patch.sortBy;
    }
    if (patch.googleClientId !== undefined) next.googleClientId = patch.googleClientId;
    if (patch.microsoftClientId !== undefined) next.microsoftClientId = patch.microsoftClientId;
    const previousGoogleId = this.#settings.googleClientId;
    const previousMicrosoftId = this.#settings.microsoftClientId;
    if (patch.googleClientSecret !== undefined) {
      if (patch.googleClientSecret === '') await this.#secrets.remove(GOOGLE_CLIENT_SECRET_KEY);
      else await this.#secrets.set(GOOGLE_CLIENT_SECRET_KEY, patch.googleClientSecret);
    }
    if (patch.portableSecrets !== undefined) {
      await this.#secrets.setPortable(patch.portableSecrets);
      next.portableSecrets = this.#env.crypto.portable();
    }
    this.#settings = next;
    if (
      next.googleClientId !== previousGoogleId
      || next.microsoftClientId !== previousMicrosoftId
      || patch.googleClientSecret !== undefined
    ) {
      this.#credentials.forgetAll();
    }
    await this.#saveSettings();
    this.#emit();
  }

  async #importVcf(bookId: string): Promise<{ added: number; skipped: number } | null> {
    const book = this.#editableBook(bookId);
    const file = await this.#env.pickOpenVcf();
    if (file === null) return null;
    return this.#addCards(book.id, await this.#readVcf(file));
  }

  async #readVcf(file: string): Promise<ParsedVcf> {
    try {
      return parseVcf(await readFile(file, 'utf8'));
    } catch (error) {
      throw new Error(t('No se pudo leer {file}: {reason}.', { file, reason: messageOf(error) }));
    }
  }

  async #importOpened(id: string, bookId: string): Promise<{ added: number; skipped: number }> {
    const parsed = this.#openedCards.get(id);
    if (parsed === undefined) throw new Error(t('Ese fichero ya se importó. Vuelve a abrirlo si quieres repetirlo.'));
    const result = await this.#addCards(bookId, parsed);
    this.#openedCards.delete(id);
    return result;
  }

  /** Añade a la libreta los contactos que no tenga ya. */
  async #addCards(bookId: string, parsed: ParsedVcf): Promise<{ added: number; skipped: number }> {
    const result = await this.#withBookLock(bookId, async () => {
      this.#editableBook(bookId);
      let skipped = parsed.skipped;
      let added = 0;
      const known = this.#store.contacts([bookId]).map((contact) => contact.fields);
      for (const fields of parsed.cards) {
        if (known.some((existing) => sameContactFields(existing, fields))) {
          skipped += 1;
          continue;
        }
        await this.#store.create(bookId, fields);
        known.push(fields);
        added += 1;
      }
      return { added, skipped };
    });
    if (result.added > 0) {
      this.#emit();
      this.#scheduleSoon();
    }
    return result;
  }

  async #exportVcf(bookIds: string[]): Promise<number | null> {
    const uniqueIds = [...new Set(bookIds)];
    for (const bookId of uniqueIds) {
      if (this.#findBook(bookId) === undefined) {
        throw new Error(t('No existe la libreta «{id}».', { id: bookId }));
      }
    }
    const file = await this.#env.pickSaveVcf('contactos.vcf');
    if (file === null) return null;
    const contacts: StoredContact[] = this.#store.contacts(uniqueIds);
    const pendingKeys = new Set(this.#store.pending().map((op) => {
      const target = op.kind === 'create' ? op.localId : op.remoteId;
      return `${op.bookId}\u0000${target}`;
    }));
    const text = buildVcf(contacts, (bookId) => {
      const book = this.#findBook(bookId);
      if (book === undefined) return false;
      const account = this.#findAccount(book.accountId);
      return account !== undefined && isCardDavProvider(account.provider);
    }, (contact) => pendingKeys.has(`${contact.bookId}\u0000${contact.remoteId}`));
    try {
      await writeFile(file, text, 'utf8');
    } catch (error) {
      throw new Error(t('No se pudo guardar {file}: {reason}.', { file, reason: messageOf(error) }));
    }
    return contacts.length;
  }

  async #openLink(url: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(t('El enlace no es válido.'));
    }
    if (parsed.protocol !== 'mailto:' && parsed.protocol !== 'tel:' && parsed.protocol !== 'https:') {
      throw new Error(t('Solo se pueden abrir enlaces mailto:, tel: o https:.'));
    }
    await this.#env.openExternal(url);
  }

  // --- Sincronización ----------------------------------------------------

  #photoSources(): string[] {
    const localAccounts = new Set(
      this.#data.accounts.filter((account) => account.local === true).map((account) => account.id),
    );
    const bookIds = this.#data.books
      .filter((book) => !localAccounts.has(book.accountId))
      .map((book) => book.id);
    const sources: string[] = [];
    for (const contact of this.#store.contacts(bookIds)) {
      if (contact.photo !== null) sources.push(contact.photo);
    }
    return sources;
  }

  #schedulePhotos(): void {
    if (this.#stopped) return;
    if (this.#photoLoop !== null) {
      this.#photoRerun = true;
      return;
    }
    const run = this.#runPhotos().catch((error: unknown) => {
      this.#recordHostError(error);
    });
    this.#photoLoop = run;
    void run.finally(() => {
      if (this.#photoLoop === run) this.#photoLoop = null;
    });
  }

  async #runPhotos(): Promise<void> {
    do {
      this.#photoRerun = false;
      if (this.#stopped) break;
      await this.#photos.refresh(this.#photoSources(), () => this.#emit(), () => this.#stopped || this.#removing.size > 0);
      if (this.#stopped) break;
      await this.#photos.prune(() => this.#photoSources());
    } while (this.#photoRerun && !this.#stopped);
  }

  #requestSync(): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    return this.#syncRound().catch((error: unknown) => {
      this.#recordHostError(error);
    });
  }

  #syncRound(): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    if (this.#round !== null) {
      this.#rerun = true;
      return this.#round;
    }
    const run = this.#runRound();
    this.#round = run;
    void run.finally(() => {
      if (this.#round === run) this.#round = null;
    });
    return run;
  }

  async #runRound(): Promise<void> {
    do {
      this.#rerun = false;
      if (this.#stopped) break;
      const ids = this.#data.accounts
        .map((account) => account.id)
        .filter((id) => !this.#removing.has(id));
      await Promise.all(ids.map((id) => this.#syncAccount(id).catch((error: unknown) => {
        this.#recordHostError(error);
      })));
      this.#lastSyncAt = this.#env.now();
    } while (this.#rerun && !this.#stopped);
    if (!this.#stopped) this.#schedulePhotos();
  }

  #syncAccount(accountId: string): Promise<void> {
    const previous = this.#accountRuns.get(accountId) ?? Promise.resolve();
    const run = previous.then(() => this.#runAccount(accountId));
    const tail = run.catch(() => {});
    this.#accountRuns.set(accountId, tail);
    void tail.then(() => {
      if (this.#accountRuns.get(accountId) === tail) this.#accountRuns.delete(accountId);
    });
    return run;
  }

  async #runAccount(accountId: string): Promise<void> {
    if (this.#findAccount(accountId)?.local === true) return;
    const account = this.#findAccount(accountId);
    if (this.#stopped || account === undefined || this.#removing.has(accountId) || this.#needsAuth.has(accountId)) return;
    const until = this.#rateLimitedUntil.get(accountId);
    if (until !== undefined && this.#env.now() < until) return;
    this.#accountStates.set(accountId, { state: 'syncing', message: '', lastSync: this.#lastSyncFor(accountId) });
    this.#emit();
    try {
      const source = this.#credentials.source(account);
      let remoteBooks: RemoteBook[];
      try {
        remoteBooks = await source.listBooks();
      } catch (error) {
        this.#handleAccountError(account, error);
        return;
      }
      if (this.#stopped || this.#removing.has(accountId) || this.#findAccount(accountId) === undefined) return;
      const dirty = await this.#reconcileBooks(accountId, remoteBooks);
      if (this.#stopped || this.#removing.has(accountId) || this.#findAccount(accountId) === undefined) return;
      if (dirty) await this.#saveAccounts();
      const books = this.#data.books.filter((book) => book.accountId === accountId);
      let firstBookError: SourceError | null = null;
      for (const book of books) {
        if (this.#stopped || this.#removing.has(accountId) || this.#findAccount(accountId) === undefined) return;
        const result = await this.#withBookLock(
          book.id,
          () => this.#store.sync(this.#bookConfig(book), source),
        );
        if (result.error !== null) {
          if (result.error.kind === 'auth' || result.error.kind === 'network') {
            this.#handleAccountError(account, result.error);
            return;
          }
          firstBookError ??= result.error;
          this.#emit();
          continue;
        }
        this.#emit();
      }
      if (this.#stopped || this.#removing.has(accountId) || this.#findAccount(accountId) === undefined) return;
      if (firstBookError !== null) {
        this.#handleAccountError(account, firstBookError);
        return;
      }
      this.#clearRateLimit(accountId);
      this.#accountStates.set(accountId, {
        state: 'idle',
        message: '',
        lastSync: this.#env.now(),
      });
      this.#emit();
    } catch (error) {
      this.#handleAccountError(account, error);
    }
  }

  async #reconcileBooks(accountId: string, remoteBooks: readonly RemoteBook[]): Promise<boolean> {
    if (this.#removing.has(accountId)) return false;
    const existing = this.#data.books.filter((book) => book.accountId === accountId);
    const byRemote = new Map(existing.map((book) => [book.remote.remoteId, book]));
    const seen = new Set<string>();
    let dirty = false;
    for (const remote of remoteBooks) {
      if (seen.has(remote.remoteId)) continue;
      seen.add(remote.remoteId);
      const current = byRemote.get(remote.remoteId);
      if (current === undefined) {
        this.#data.books.push({
          id: this.#newId(),
          accountId,
          remote: cloneRemote(remote),
          visible: true,
        });
        dirty = true;
      } else if (!sameRemote(current.remote, remote)) {
        current.remote = cloneRemote(remote);
        dirty = true;
      }
    }
    for (const book of existing) {
      if (seen.has(book.remote.remoteId)) continue;
      const removed = await this.#withBookLock(book.id, async () => {
        if (this.#store.conflicts().some((conflict) => conflict.bookId === book.id)) return false;
        if (this.#store.pending().some((op) => op.bookId === book.id)) return false;
        await this.#store.removeBook(book.id);
        this.#data.books = this.#data.books.filter((item) => item.id !== book.id);
        return true;
      });
      if (removed) dirty = true;
    }
    return dirty;
  }

  #handleAccountError(account: StoredAccount, error: unknown): void {
    const sourceError = error instanceof SourceError
      ? error
      : new SourceError('protocol', error instanceof Error ? error.message : String(error));
    const now = this.#env.now();
    const lastSync = now;
    if (sourceError.kind === 'auth') {
      this.#needsAuth.add(account.id);
      this.#accountStates.set(account.id, {
        state: 'needsAuth',
        message: sourceError.message,
        lastSync,
      });
    } else if (sourceError.kind === 'network') {
      this.#accountStates.set(account.id, {
        state: 'offline',
        message: sourceError.message,
        lastSync,
      });
    } else if (sourceError.kind === 'rateLimit') {
      this.#accountStates.set(account.id, {
        state: 'error',
        message: sourceError.message,
        lastSync,
      });
      if (sourceError.retryAfterMs !== null && sourceError.retryAfterMs > 0) {
        this.#rateLimitedUntil.set(account.id, now + sourceError.retryAfterMs);
        this.#scheduleRateRetry(account.id, sourceError.retryAfterMs);
      }
    } else {
      this.#accountStates.set(account.id, {
        state: 'error',
        message: sourceError.message,
        lastSync,
      });
    }
    console.warn(`Contactos: fallo al sincronizar «${account.label}»: ${sourceError.message}`);
    this.#emit();
  }

  #scheduleRateRetry(accountId: string, delayMs: number): void {
    if (this.#stopped) return;
    const previous = this.#rateTimers.get(accountId);
    if (previous !== undefined) clearTimeout(previous);
    const timer = setTimeout(() => {
      this.#rateTimers.delete(accountId);
      this.#rateLimitedUntil.delete(accountId);
      void this.#requestSync();
    }, delayMs);
    (timer as unknown as { unref?: () => void }).unref?.();
    this.#rateTimers.set(accountId, timer);
  }

  #clearRateLimit(accountId: string): void {
    const timer = this.#rateTimers.get(accountId);
    if (timer !== undefined) clearTimeout(timer);
    this.#rateTimers.delete(accountId);
    this.#rateLimitedUntil.delete(accountId);
  }

  #armSyncTimer(): void {
    if (this.#syncTimer !== null) {
      clearInterval(this.#syncTimer);
      this.#syncTimer = null;
    }
    if (!this.#started || this.#stopped) return;
    this.#syncTimer = setInterval(() => {
      void this.#requestSync();
    }, SYNC_INTERVAL_MS);
    (this.#syncTimer as unknown as { unref?: () => void }).unref?.();
  }

  #scheduleSoon(): void {
    if (this.#stopped) return;
    if (this.#soonTimer !== null) clearTimeout(this.#soonTimer);
    this.#soonTimer = setTimeout(() => {
      this.#soonTimer = null;
      void this.#requestSync();
    }, SYNC_DELAY_MS);
    (this.#soonTimer as unknown as { unref?: () => void }).unref?.();
  }

  #recordHostError(error: unknown): void {
    const message = error instanceof Error ? error.name : typeof error;
    console.error(`Contactos: error inesperado en la sincronización (${message}).`);
  }

  // --- Utilidades --------------------------------------------------------

  #emit(): void {
    if (this.#stopped) return;
    if (this.#listeners.size === 0) return;
    const now = this.#env.now();
    if (this.#lastEmit === null || now - this.#lastEmit >= SNAPSHOT_MIN_MS) {
      this.#lastEmit = now;
      const snapshot = this.#snapshot();
      for (const listener of [...this.#listeners]) listener(snapshot);
      return;
    }
    if (this.#emitTimer !== null) return;
    const wait = Math.max(0, SNAPSHOT_MIN_MS - (now - this.#lastEmit));
    this.#emitTimer = setTimeout(() => {
      this.#emitTimer = null;
      this.#lastEmit = this.#env.now();
      const snapshot = this.#snapshot();
      for (const listener of [...this.#listeners]) listener(snapshot);
    }, wait);
    (this.#emitTimer as unknown as { unref?: () => void }).unref?.();
  }

  #withBookLock<T>(bookId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#bookLocks.get(bookId) ?? Promise.resolve();
    const run = previous.then(task);
    const tail = run.then(() => undefined, () => undefined);
    this.#bookLocks.set(bookId, tail);
    void tail.then(() => {
      if (this.#bookLocks.get(bookId) === tail) this.#bookLocks.delete(bookId);
    });
    return run;
  }

  #bookConfig(book: StoredBook): BookConfig {
    return { id: book.id, accountId: book.accountId, remote: book.remote };
  }

  #findAccount(accountId: string): StoredAccount | undefined {
    return this.#data.accounts.find((account) => account.id === accountId);
  }

  #findBook(bookId: string): StoredBook | undefined {
    return this.#data.books.find((book) => book.id === bookId);
  }

  #lastSyncFor(accountId: string): number | null {
    return this.#accountStates.get(accountId)?.lastSync ?? null;
  }

  #saveAccounts(): Promise<void> {
    return this.#accountsStore.saveAccounts(this.#data);
  }

  #saveSettings(): Promise<void> {
    return this.#accountsStore.saveSettings(this.#settings);
  }
}
