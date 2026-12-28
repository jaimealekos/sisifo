// Servicios del proceso principal: ajustes, cuentas y calendarios, secretos, sincronización
// periódica, recordatorios, OAuth de Google por loopback, import/export y la implementación
// de `HostApi` (todas las funciones de `MementoApi` salvo las de ventana).

import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  CalDavClient,
  DavError,
  IcsError,
  TokenKeeper,
  addDays,
  basicAuth,
  buildAuthUrl,
  createPkce,
  draftFor,
  exchangeCode,
  googleCalDavUrl,
  joinCalendar,
  listGoogleCalendars,
  parseRedirect,
  splitCalendar,
  startOfDay,
  uidOf,
  zonedParts,
} from '@memento/core';
import type {
  Account,
  AppSnapshot,
  CalDavCredentials,
  CalendarConfig,
  CalendarGroup,
  CalendarPatch,
  Conflict,
  DiscoveredCalendar,
  EditMode,
  EventDraft,
  HttpFn,
  OAuthTokens,
  Occurrence,
  OccurrenceRef,
  ProviderKind,
  Settings,
  SyncError,
  SyncStatus,
  TimeRange,
  UndoInfo,
} from '@memento/core';
import { CacheStore, Editor, Outbox, Query, SyncEngine, calDavProvider, icsProvider } from '@memento/core/node';
import type { Provider, SyncReport } from '@memento/core/node';
import type { Command, MementoApi, OpenTargetPreview } from '@memento/app/platform';

import type { SearchResult } from '../suite-contract.ts';
import { locale, t } from '../i18n/index.ts';
import { startLoopback } from './loopback.ts';
import { Scheduler } from './scheduler.ts';
import type { HostCrypto } from './secrets.ts';
import { Secrets } from './secrets.ts';
import {
  DEFAULT_CALENDAR_COLOR,
  DEFAULT_CALENDAR_NAME,
  SettingsStore,
  normalizeSettings,
} from './settings-store.ts';
import type { MementoData, MementoWindow } from './settings-store.ts';

const APP_NAME = 'Memento';
const WINDOW_FOCUS_MIN_MS = 60_000;
const STOP_WAIT_MS = 5_000;
const TOOLTIP_MAX_CHARS = 127;
const MAX_TARGET_BYTES = 5 * 1024 * 1024;

function todayPrefix(): string {
  return t('{app} — hoy: ', { app: APP_NAME });
}

function nothingToday(): string {
  return t('{app} — Nada más hoy', { app: APP_NAME });
}

/** Recorta un título a `room` caracteres añadiendo puntos suspensivos. */
function shorten(text: string, room: number): string {
  if (text.length <= room) return text;
  if (room <= 1) return '…';
  return `${text.slice(0, room - 1)}…`;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isICloudHostname(hostname: string): boolean {
  return hostname === 'icloud.com' || hostname.endsWith('.icloud.com');
}

/** Mismo host; en iCloud cualquier subdominio de icloud.com cuenta como el mismo servidor. */
export function sameServerHost(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    if (ua.host.toLowerCase() === ub.host.toLowerCase()) return true;
    const ha = ua.hostname.toLowerCase();
    const hb = ub.hostname.toLowerCase();
    return isICloudHostname(ha) && isICloudHostname(hb);
  } catch {
    return false;
  }
}

function hostLabelOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Grupo de un calendario CalDAV: propio si el dueño es el usuario; sin dueño, decide readOnly. */
export function calendarGroup(ownerAddresses: string[], username: string, readOnly: boolean): CalendarGroup {
  if (ownerAddresses.length === 0) return readOnly ? 'shared' : 'mine';
  const user = username.toLowerCase();
  return ownerAddresses.some((address) => address.toLowerCase() === user) ? 'mine' : 'shared';
}

/** Servicios del sistema que inyecta `main` para no depender de Electron aquí. */
export interface HostEnv {
  dataDir: string;
  http: HttpFn;
  crypto: HostCrypto;
  notify(n: { title: string; body: string; onClick: () => void }): void;
  openExternal(url: string): Promise<void>;
  pickOpenIcs(): Promise<string | null>;
  pickSaveIcs(defaultName: string): Promise<string | null>;
  setLoginItem(openAtLogin: boolean): void;
  showWindow(): void;
  /** Emite un comando al renderer por el canal de eventos `memento:command`. */
  sendCommand(command: Command): void;
  now(): number;
  timeZone(): string;
  random(bytes: number): Uint8Array;
}

/** Funciones de `MementoApi` que implementa el host (las de ventana/preload quedan fuera). */
export type HostApi = Omit<
  MementoApi,
  'windowControl' | 'onSnapshot' | 'onCommand' | 'pathForFile' | 'onMaximizedChange'
  | 'rendererReady' | 'openTargetDone'
>;

function hexOf(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isErrno(error: unknown, ...codes: string[]): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && codes.includes(code);
}

/** Lee un .ics del disco con tope de 5 MB y errores listos para mostrar. */
async function readIcsFile(filePath: string): Promise<string> {
  const name = basename(filePath);
  let info;
  try {
    info = await stat(filePath);
  } catch (error) {
    if (isErrno(error, 'ENOENT')) throw new Error(t('No se encontró el fichero «{name}».', { name }));
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(t('No se pudo leer «{name}»: {detail}.', { name, detail }), { cause: error });
  }
  if (!info.isFile()) throw new Error(t('«{name}» no es un fichero.', { name }));
  if (info.size > MAX_TARGET_BYTES) {
    throw new Error(t('«{name}» supera el límite de 5 MB.', { name }));
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(filePath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(t('No se pudo leer «{name}»: {detail}.', { name, detail }), { cause: error });
  }
  if (bytes.byteLength > MAX_TARGET_BYTES) {
    throw new Error(t('«{name}» supera el límite de 5 MB.', { name }));
  }
  return bytes.toString('utf8');
}

/** Fecha y calendario del resultado de búsqueda de la suite. */
function searchDetail(occ: Occurrence, calendarName: string, tz: string): string {
  const p = zonedParts(occ.start, tz);
  const date = new Intl.DateTimeFormat(locale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: tz,
  }).format(new Date(occ.start));
  const clock = `${p.hour}:${String(p.minute).padStart(2, '0')}`;
  const when = occ.allDay ? `${date} · ${t('Todo el día')}` : `${date} · ${clock}`;
  return calendarName === '' ? when : `${when} · ${calendarName}`;
}

/** Lee y parsea un JSON; ausente (`ENOENT`) → null. Cualquier otro fallo se propaga. */
async function readJson(file: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return null;
    throw error;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(t('El fichero «{file}» no es JSON válido.', { file }), { cause: error });
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value), 'utf8');
}

function isConflict(value: unknown): value is Conflict {
  const raw = asRecord(value);
  return raw !== null
    && typeof raw['id'] === 'string'
    && typeof raw['calendarId'] === 'string'
    && typeof raw['href'] === 'string'
    && typeof raw['title'] === 'string'
    && (raw['localIcs'] === null || typeof raw['localIcs'] === 'string')
    && typeof raw['at'] === 'number';
}

async function readConflicts(file: string): Promise<Conflict[]> {
  const value = await readJson(file);
  return Array.isArray(value) ? value.filter(isConflict) : [];
}

async function readFired(file: string): Promise<Map<string, number>> {
  const value = await readJson(file);
  const record = asRecord(value);
  const fired = new Map<string, number>();
  if (record === null) return fired;
  for (const [key, at] of Object.entries(record)) {
    if (typeof at === 'number' && Number.isFinite(at)) fired.set(key, at);
  }
  return fired;
}

function tokensOf(secret: string, account: Account): OAuthTokens {
  let parsed: unknown;
  try {
    parsed = JSON.parse(secret) as unknown;
  } catch {
    throw new DavError('auth', account.username, null,
      t('Los permisos de «{label}» están dañados; vuelve a conectar la cuenta.', { label: account.label }));
  }
  const raw = asRecord(parsed);
  if (raw === null
    || typeof raw['accessToken'] !== 'string'
    || typeof raw['refreshToken'] !== 'string'
    || typeof raw['expiresAt'] !== 'number') {
    throw new DavError('auth', account.username, null,
      t('Los permisos de «{label}» están incompletos; vuelve a conectar la cuenta.', { label: account.label }));
  }
  return {
    accessToken: raw['accessToken'],
    refreshToken: raw['refreshToken'],
    expiresAt: raw['expiresAt'],
    email: typeof raw['email'] === 'string' ? raw['email'] : null,
  };
}

export class Host {
  /** API salvo las funciones de ventana. */
  readonly api: HostApi;

  readonly #env: HostEnv;
  #data: MementoData;
  readonly #settingsStore: SettingsStore;
  readonly #secrets: Secrets;
  readonly #cache: CacheStore;
  readonly #outbox: Outbox;
  readonly #query: Query;
  readonly #engine: SyncEngine;
  readonly #editor: Editor;
  readonly #scheduler: Scheduler;

  #conflicts: Conflict[];
  readonly #fired: Map<string, number>;
  readonly #listeners = new Set<(s: AppSnapshot) => void>();
  readonly #authFailed = new Set<string>();

  #errors: SyncError[] = [];
  #state: SyncStatus['state'] = 'idle';
  #lastSync: number | null = null;
  #running: Promise<void> | null = null;
  #rerun = false;
  #syncTimer: ReturnType<typeof setTimeout> | null = null;
  #started = false;

  private constructor(
    env: HostEnv,
    data: MementoData,
    settingsStore: SettingsStore,
    secrets: Secrets,
    cache: CacheStore,
    outbox: Outbox,
    conflicts: Conflict[],
    fired: Map<string, number>,
  ) {
    this.#env = env;
    this.#data = data;
    this.#settingsStore = settingsStore;
    this.#secrets = secrets;
    this.#cache = cache;
    this.#outbox = outbox;
    this.#conflicts = conflicts;
    this.#fired = fired;
    this.#query = new Query(cache, () => this.#data.calendars, () => env.timeZone());
    this.#engine = new SyncEngine({
      cache,
      outbox,
      providerFor: (cal) => this.#providerFor(cal),
      now: () => env.now(),
      newId: () => this.#newId(),
    });
    this.#editor = new Editor({
      cache,
      outbox,
      calendar: (id) => this.#calendar(id),
      now: () => env.now(),
      newId: () => this.#newId(),
      displayTz: () => env.timeZone(),
    });
    this.#scheduler = new Scheduler({
      notifications: () => this.#data.settings.notifications,
      now: () => env.now(),
      timeZone: () => env.timeZone(),
      dueAlarms: (from, to) => this.#query.dueAlarms(from, to),
      fired: this.#fired,
      persistFired: () => this.#persistFired(),
      notify: (n) => env.notify(n),
      showWindow: () => env.showWindow(),
      openEvent: (ref) => env.sendCommand({ type: 'open-event', ref }),
    });
    this.api = this.#buildApi();
  }

  /** Carga ajustes, secretos, caché, outbox y conflictos de `env.dataDir`. */
  static async create(env: HostEnv): Promise<Host> {
    await mkdir(env.dataDir, { recursive: true });
    const settingsStore = new SettingsStore(join(env.dataDir, 'settings.json'));
    const data = await settingsStore.load();
    await mkdir(data.settings.themesDir ?? join(env.dataDir, 'themes'), { recursive: true });
    const cache = await CacheStore.open(join(env.dataDir, 'cache'));
    const outbox = await Outbox.open(join(env.dataDir, 'outbox.json'));
    const secrets = await Secrets.open(join(env.dataDir, 'secrets.json'), env.crypto);
    // Manda la presencia de `secrets.key`, no lo que diga `settings.json`.
    data.settings.portableSecrets = env.crypto.portable();
    const conflicts = await readConflicts(join(env.dataDir, 'conflicts.json'));
    const fired = await readFired(join(env.dataDir, 'alarms-fired.json'));
    return new Host(env, data, settingsStore, secrets, cache, outbox, conflicts, fired);
  }

  onSnapshot(cb: (s: AppSnapshot) => void): () => void {
    this.#listeners.add(cb);
    return () => {
      this.#listeners.delete(cb);
    };
  }

  /** Primera sincronización + temporizadores de sincronización y recordatorios. */
  start(): void {
    if (this.#started) return;
    this.#started = true;
    this.#requestSync();
    this.#scheduler.start();
    this.#armSyncTimer();
  }

  /** Para temporizadores y espera la sincronización en curso (máx. 5 s). */
  async stop(): Promise<void> {
    this.#started = false;
    this.#rerun = false;
    this.#scheduler.stop();
    if (this.#syncTimer !== null) {
      clearTimeout(this.#syncTimer);
      this.#syncTimer = null;
    }
    const running = this.#running;
    if (running === null) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, STOP_WAIT_MS);
    });
    try {
      await Promise.race([running, timeout]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  /** Sincroniza si la última fue hace más de 60 s. */
  windowFocused(): void {
    if (this.#lastSync === null || this.#env.now() - this.#lastSync > WINDOW_FOCUS_MIN_MS) {
      this.#requestSync();
    }
  }

  /** Guarda el estado de la ventana dentro de `settings.json` (lo llama `main`). */
  async saveWindowState(state: MementoWindow): Promise<void> {
    this.#data.window = state;
    await this.#persistSettings();
  }

  /** Texto de la bandeja: «Memento — hoy: 10:00 Dentista · 21:00 Cena» (máx. 3, ≤ 127). */
  trayTooltip(): string {
    const tz = this.#env.timeZone();
    const now = this.#env.now();
    const entries: Array<{ label: string; title: string }> = [];
    for (const occ of this.occurrencesForDay(now)) {
      if (entries.length >= 3) break;
      if (occ.status === 'cancelled' || occ.end <= now) continue;
      entries.push({ label: occ.allDay ? t('Todo el día') : this.#clock(occ.start, tz), title: occ.title });
    }
    if (entries.length === 0) return nothingToday();
    const prefix = todayPrefix();
    const separatorLength = (entries.length - 1) * 3; // « · »
    const perEntry = Math.floor((TOOLTIP_MAX_CHARS - prefix.length - separatorLength) / entries.length);
    const parts = entries.map((entry) => {
      const label = `${entry.label} `;
      return label + shorten(entry.title, Math.max(1, perEntry - label.length));
    });
    return `${prefix}${parts.join(' · ')}`;
  }

  /** Resultados de la búsqueda de la suite: fecha y calendario como detalle. */
  searchResults(query: string, limit: number): SearchResult[] {
    if (limit <= 0) return [];
    const calendars = new Map(this.#data.calendars.map((calendar) => [calendar.id, calendar]));
    const tz = this.#env.timeZone();
    return this.#query.search(query, this.#env.now(), limit).map((occ) => ({
      id: JSON.stringify({ calendarId: occ.calendarId, href: occ.href, recurrenceId: occ.recurrenceId }),
      title: occ.title,
      detail: searchDetail(occ, calendars.get(occ.calendarId)?.name ?? '', tz),
    }));
  }

  /** Lee y analiza un .ics para enseñarlo antes de importar; no escribe nada. */
  async previewIcs(filePath: string): Promise<OpenTargetPreview> {
    const name = basename(filePath);
    const ics = await readIcsFile(filePath);
    let parts: Array<{ uid: string; ics: string }>;
    try {
      parts = splitCalendar(ics);
    } catch (error) {
      throw new Error(t('«{name}» no es un calendario válido.', { name }), { cause: error });
    }
    if (parts.length === 0) throw new Error(t('«{name}» no contiene eventos.', { name }));
    const existing = this.#existingUids();
    const tz = this.#env.timeZone();
    const dummy: CalendarConfig = {
      id: '',
      accountId: null,
      kind: 'caldav',
      url: '',
      name: '',
      color: '#000000',
      group: 'mine',
      readOnly: false,
      hidden: false,
      order: 0,
      highlighted: false,
      localOverrides: [],
    };
    const events = parts.map((part) => {
      try {
        const draft = draftFor(dummy, { href: '', etag: '', ics: part.ics }, null, tz);
        return {
          uid: part.uid,
          title: draft.title,
          start: draft.start,
          end: draft.end,
          allDay: draft.allDay,
          recurring: draft.recurrence !== null,
          duplicate: existing.has(part.uid),
        };
      } catch (error) {
        throw new Error(t('«{name}» no es un calendario válido.', { name }), { cause: error });
      }
    });
    return { path: filePath, filename: name, events };
  }

  /** Importa un .ics confirmado, saltándose los UIDs indicados y los que ya estén en el calendario. */
  async importTarget(calendarId: string, filePath: string, skipUids: readonly string[]): Promise<number> {
    const ics = await readIcsFile(filePath);
    const count = await this.#editor.importIcs(calendarId, ics, { skipUids, skipExisting: true });
    this.#emit();
    this.#requestSync();
    return count;
  }

  /** Ocurrencias (visibles) que solapan el día local de `t`. */
  occurrencesForDay(t: number): Occurrence[] {
    const tz = this.#env.timeZone();
    const start = startOfDay(t, tz);
    return this.#query.occurrences({ start, end: addDays(start, 1, tz) });
  }

  // --- API ---------------------------------------------------------------

  #buildApi(): HostApi {
    return {
      getSnapshot: async () => this.#snapshot(),
      getOccurrences: async (range: TimeRange) => this.#query.occurrences(range),
      getMonthDensity: async (range: TimeRange) => this.#query.density(range),
      search: async (query: string) => this.#query.search(query, this.#env.now()),
      getDraft: async (ref: OccurrenceRef) => this.#draft(ref),
      createEvent: async (draft: EventDraft) => this.#edit(() => this.#editor.create(draft)),
      updateEvent: async (ref: OccurrenceRef, draft: EventDraft, mode: EditMode) =>
        this.#edit(() => this.#editor.update(ref, draft, mode)),
      moveEvent: async (ref: OccurrenceRef, start: number, end: number, mode: EditMode) =>
        this.#edit(() => this.#editor.move(ref, start, end, mode)),
      deleteEvent: async (ref: OccurrenceRef, mode: EditMode) => this.#edit(() => this.#editor.remove(ref, mode)),
      moveToCalendar: async (ref: OccurrenceRef, calendarId: string) =>
        this.#edit(() => this.#editor.moveToCalendar(ref, calendarId)),
      undo: async () => {
        const info = await this.#editor.undo();
        this.#emit();
        if (info !== null) this.#requestSync();
        return info;
      },
      reapplyConflict: async (conflictId: string) => this.#reapply(conflictId),
      dismissConflict: async (conflictId: string) => this.#dismiss(conflictId),
      syncNow: async () => {
        await this.#sync();
      },
      discoverCalDav: async (input: CalDavCredentials & { urls: string[] }) => this.#discover(input),
      addCalDavCalendars: async (input: CalDavCredentials & { calendars: DiscoveredCalendar[] }) =>
        this.#addCalDav(input),
      setAccountPassword: async (accountId: string, password: string) => this.#setPassword(accountId, password),
      addGoogleAccount: async () => this.#addGoogleAccount(),
      addGoogleCalendars: async (accountId: string, calendars: DiscoveredCalendar[]) =>
        this.#addCalendars(accountId, 'google', calendars),
      addIcsSubscription: async (url: string, name: string) => this.#addIcs(url, name),
      updateCalendar: async (id: string, patch: CalendarPatch) => this.#updateCalendar(id, patch),
      removeCalendar: async (id: string) => this.#removeCalendar(id),
      showOnly: async (id: string) => this.#showOnly(id),
      updateSettings: async (patch: Partial<Settings>) => this.#updateSettings(patch),
      listSkins: async () => this.#listSkins(),
      readSkin: async (name: string) => this.#readSkin(name),
      importIcs: async (calendarId: string, filePath: string | null) => this.#importIcs(calendarId, filePath),
      importTarget: async (calendarId: string, filePath: string, skipUids: string[]) =>
        this.importTarget(calendarId, filePath, skipUids),
      exportIcs: async (calendarId: string) => this.#exportIcs(calendarId),
    };
  }

  async #edit<T extends UndoInfo>(action: () => Promise<T>): Promise<T> {
    const info = await action();
    this.#emit();
    this.#requestSync();
    return info;
  }

  #draft(ref: OccurrenceRef): EventDraft {
    const cal = this.#calendar(ref.calendarId);
    const res = this.#cache.get(ref.calendarId).resources[ref.href];
    if (res === undefined) {
      throw new Error(t('El evento ya no existe; puede que se haya borrado en otro dispositivo.'));
    }
    return draftFor(cal, res, ref.recurrenceId, this.#env.timeZone());
  }

  async #reapply(conflictId: string): Promise<void> {
    const index = this.#conflicts.findIndex((conflict) => conflict.id === conflictId);
    if (index === -1) throw new Error(t('El conflicto ya no existe.'));
    const conflict = this.#conflicts[index]!;
    await this.#editor.reapply(conflict.calendarId, conflict.href, conflict.localIcs);
    this.#conflicts.splice(index, 1);
    await this.#persistConflicts();
    this.#emit();
    this.#requestSync();
  }

  async #dismiss(conflictId: string): Promise<void> {
    const index = this.#conflicts.findIndex((conflict) => conflict.id === conflictId);
    if (index === -1) return;
    this.#conflicts.splice(index, 1);
    await this.#persistConflicts();
    this.#emit();
  }

  async #discover(input: CalDavCredentials & { urls: string[] }): Promise<DiscoveredCalendar[]> {
    const client = new CalDavClient(this.#env.http, async () => basicAuth(input.username, input.password));
    if (input.urls.length === 0) {
      // Zoho no soporta el descubrimiento por servidor y devuelve []; la interfaz pide las URLs.
      const discovered = await client.discover('https://calendar.zoho.eu/caldav/');
      return Promise.all(discovered.map(async (info) => ({
        url: info.url,
        name: info.displayName ?? t(DEFAULT_CALENDAR_NAME),
        color: info.color ?? DEFAULT_CALENDAR_COLOR,
        readOnly: info.readOnly,
        group: calendarGroup(await client.ownerAddresses(info.url), input.username, info.readOnly),
      })));
    }

    const result: DiscoveredCalendar[] = [];
    const pushFound = async (found: { url: string; displayName: string | null; color: string | null; readOnly: boolean }) => {
      if (result.some((calendar) => calendar.url === found.url)) return;
      result.push({
        url: found.url,
        name: found.displayName ?? t(DEFAULT_CALENDAR_NAME),
        color: found.color ?? DEFAULT_CALENDAR_COLOR,
        readOnly: found.readOnly,
        group: calendarGroup(await client.ownerAddresses(found.url), input.username, found.readOnly),
      });
    };
    const discoverFrom = async (url: string) => {
      let discovered: Awaited<ReturnType<CalDavClient['discover']>>;
      try {
        discovered = await client.discover(url);
      } catch (cause) {
        // Zoho responde 401 en /.well-known/caldav aunque la contraseña sea buena: un 401 de una
        // URL distinta de la escrita no prueba nada. El de la URL del calendario sí es fiable.
        if (cause instanceof DavError && cause.kind === 'auth' && cause.url !== url) return;
        throw cause;
      }
      for (const found of discovered) await pushFound(found);
    };

    for (const raw of input.urls) {
      const url = raw.endsWith('/') ? raw : `${raw}/`;
      let info: Awaited<ReturnType<CalDavClient['info']>>;
      try {
        info = await client.info(url);
      } catch (error) {
        // La URL no es un calendario (p. ej. la raíz de Zoho, que responde 400): se buscan
        // los calendarios desde ahí y, si no aparece ninguno, la interfaz explica qué hacer.
        if (!(error instanceof DavError) || (error.kind !== 'protocol' && error.kind !== 'notFound')) throw error;
        await discoverFrom(url);
        continue;
      }
      if (!info.isCalendar) {
        // 207 sin resourcetype calendar (raíz de iCloud, Nextcloud, Fastmail): se descubre desde ahí.
        await discoverFrom(url);
        continue;
      }
      await pushFound({ url, ...info });
    }
    return result;
  }

  async #addCalDav(input: CalDavCredentials & { calendars: DiscoveredCalendar[] }): Promise<void> {
    const newUrls = input.calendars.map((calendar) => calendar.url);
    let account = this.#data.accounts.find(
      (candidate) => candidate.kind === 'caldav'
        && candidate.username === input.username
        && this.#data.calendars.some(
          (cal) => cal.accountId === candidate.id && newUrls.some((url) => sameServerHost(cal.url, url)),
        ),
    );
    if (account === undefined) {
      const host = newUrls.length > 0 ? hostLabelOf(newUrls[0]!) : '';
      account = {
        id: this.#newId(),
        kind: 'caldav',
        label: host === '' ? input.username : `${input.username} · ${host}`,
        username: input.username,
      };
      this.#data.accounts.push(account);
    }
    await this.#secrets.set(account.id, input.password);
    this.#authFailed.delete(account.id);
    let order = this.#maxOrder();
    for (const discovered of input.calendars) {
      if (this.#data.calendars.some((cal) => cal.url === discovered.url)) continue;
      this.#data.calendars.push(
        this.#calendarConfig(account.id, 'caldav', discovered, order++),
      );
    }
    await this.#persistSettings();
    this.#emit();
    await this.#sync();
  }

  async #setPassword(accountId: string, password: string): Promise<void> {
    const account = this.#data.accounts.find((candidate) => candidate.id === accountId);
    if (account === undefined) throw new Error(t('La cuenta ya no existe.'));
    await this.#secrets.set(accountId, password);
    this.#authFailed.delete(accountId);
    this.#emit();
    await this.#sync();
  }

  async #addGoogleAccount(): Promise<DiscoveredCalendar[]> {
    const settings = this.#data.settings;
    if (settings.googleClientId === null) {
      throw new Error(t('Configura el ID de cliente de Google en Ajustes.'));
    }
    const client = { clientId: settings.googleClientId, clientSecret: settings.googleClientSecret };
    const session = await startLoopback();
    let tokens: OAuthTokens;
    try {
      const pkce = await createPkce((bytes) => this.#env.random(bytes));
      const state = hexOf(this.#env.random(16));
      const url = buildAuthUrl(client, session.redirectUri, pkce.challenge, state);
      await this.#env.openExternal(url);
      const received = await session.result;
      const code = parseRedirect(received, state);
      tokens = await exchangeCode(this.#env.http, client, code, pkce.verifier, session.redirectUri, this.#env.now());
    } finally {
      await session.close();
    }
    const calendars = await listGoogleCalendars(this.#env.http, `Bearer ${tokens.accessToken}`);
    const account: Account = {
      id: this.#newId(),
      kind: 'google',
      label: tokens.email ?? 'Google',
      username: tokens.email ?? '',
    };
    this.#data.accounts.push(account);
    await this.#secrets.set(account.id, JSON.stringify(tokens));
    await this.#persistSettings();
    this.#emit();
    return calendars.map((item) => ({
      url: googleCalDavUrl(item.id),
      name: item.name,
      color: item.color,
      readOnly: item.readOnly,
      group: item.readOnly ? 'shared' : 'mine',
    }));
  }

  async #addCalendars(accountId: string, kind: ProviderKind, calendars: DiscoveredCalendar[]): Promise<void> {
    const account = this.#data.accounts.find((candidate) => candidate.id === accountId);
    if (account === undefined) throw new Error(t('La cuenta ya no existe.'));
    let order = this.#maxOrder();
    for (const discovered of calendars) {
      if (this.#data.calendars.some((cal) => cal.url === discovered.url)) continue;
      this.#data.calendars.push(this.#calendarConfig(accountId, kind, discovered, order++));
    }
    await this.#persistSettings();
    this.#emit();
    await this.#sync();
  }

  async #addIcs(url: string, name: string): Promise<void> {
    this.#data.calendars.push({
      id: this.#newId(),
      accountId: null,
      kind: 'ics',
      url,
      name,
      color: DEFAULT_CALENDAR_COLOR,
      group: 'shared',
      readOnly: true,
      hidden: false,
      highlighted: false,
      order: this.#maxOrder(),
      localOverrides: [],
    });
    await this.#persistSettings();
    this.#emit();
    await this.#sync();
  }

  async #updateCalendar(id: string, patch: CalendarPatch): Promise<void> {
    const cal = this.#calendar(id);
    const wantsRemote = (patch.name !== undefined && patch.name !== cal.name)
      || (patch.color !== undefined && patch.color !== cal.color);
    if (patch.name !== undefined) cal.name = patch.name;
    if (patch.color !== undefined) cal.color = patch.color;
    if (patch.hidden !== undefined) cal.hidden = patch.hidden;
    if (patch.highlighted !== undefined) cal.highlighted = patch.highlighted;
    if (patch.group !== undefined) cal.group = patch.group;
    if (patch.order !== undefined) cal.order = patch.order;

    if (wantsRemote && cal.kind !== 'ics' && !cal.readOnly) {
      let accepted = false;
      try {
        accepted = await this.#providerFor(cal).setProperties({ displayName: patch.name, color: patch.color });
      } catch (error) {
        accepted = false; // se conserva como cambio local
        console.error(
          `Memento: el servidor rechazó los cambios de «${cal.name}»: `
          + `${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const fields: Array<'name' | 'color'> = [];
      if (patch.name !== undefined) fields.push('name');
      if (patch.color !== undefined) fields.push('color');
      if (accepted) {
        cal.localOverrides = cal.localOverrides.filter((field) => !fields.includes(field));
      } else {
        for (const field of fields) {
          if (!cal.localOverrides.includes(field)) cal.localOverrides.push(field);
        }
      }
    }
    await this.#persistSettings();
    this.#emit();
  }

  async #removeCalendar(id: string): Promise<void> {
    const index = this.#data.calendars.findIndex((cal) => cal.id === id);
    if (index === -1) return;
    this.#data.calendars.splice(index, 1);
    await this.#cache.drop(id);
    for (const op of this.#outbox.list(id)) {
      console.warn(`Se descarta un cambio pendiente del calendario «${id}»: ${op.title || op.href}.`);
      await this.#outbox.remove(op.id);
    }
    await this.#persistSettings();
    this.#emit();
  }

  async #showOnly(id: string): Promise<void> {
    const visible = this.#data.calendars.filter((cal) => !cal.hidden);
    const alreadyOnly = visible.length === 1 && visible[0]!.id === id;
    for (const cal of this.#data.calendars) cal.hidden = alreadyOnly ? false : cal.id !== id;
    await this.#persistSettings();
    this.#emit();
  }

  async #updateSettings(patch: Partial<Settings>): Promise<void> {
    const before = this.#data.settings;
    if (patch.portableSecrets !== undefined) await this.#secrets.setPortable(patch.portableSecrets);
    const next = normalizeSettings({ ...this.#data.settings, ...patch });
    this.#data.settings = next;
    if (next.startWithWindows !== before.startWithWindows) this.#env.setLoginItem(next.startWithWindows);
    if (next.themesDir !== null && next.themesDir !== before.themesDir) {
      await mkdir(next.themesDir, { recursive: true });
    }
    await this.#persistSettings();
    if (next.syncIntervalMinutes !== before.syncIntervalMinutes && this.#started) this.#armSyncTimer();
    this.#emit();
  }

  async #listSkins(): Promise<string[]> {
    const dir = this.#themesDir();
    await mkdir(dir, { recursive: true });
    const names = await readdir(dir);
    return names
      .filter((name) => name.toLowerCase().endsWith('.css'))
      .map((name) => name.slice(0, -4))
      .sort((a, b) => a.localeCompare(b, locale()));
  }

  async #readSkin(name: string): Promise<string> {
    if (name === '' || name.includes('/') || name.includes('\\') || name.includes('..')) {
      throw new Error(t('Nombre de skin no válido: «{name}».', { name }));
    }
    try {
      return await readFile(join(this.#themesDir(), `${name}.css`), 'utf8');
    } catch (error) {
      if (isErrno(error, 'ENOENT')) throw new Error(t('No se encontró la skin «{name}».', { name }));
      throw new Error(t('No se pudo leer la skin «{name}».', { name }), { cause: error });
    }
  }

  async #importIcs(calendarId: string, filePath: string | null): Promise<number> {
    let path = filePath;
    if (path === null) {
      path = await this.#env.pickOpenIcs();
      if (path === null) return 0;
    }
    const ics = await readFile(path, 'utf8');
    const count = await this.#editor.importIcs(calendarId, ics);
    this.#emit();
    this.#requestSync();
    return count;
  }

  async #exportIcs(calendarId: string): Promise<string | null> {
    const cal = this.#calendar(calendarId);
    const resources = Object.values(this.#cache.get(calendarId).resources).map((res) => res.ics);
    const text = joinCalendar(resources, cal.name);
    const path = await this.#env.pickSaveIcs(`${cal.name}.ics`);
    if (path === null) return null;
    await writeFile(path, text, 'utf8');
    return path;
  }

  // --- Sincronización ----------------------------------------------------

  /** Lanza una ronda; si ya hay una en curso, marcará otra al terminar (sin solapes). */
  #sync(): Promise<void> {
    if (this.#running !== null) {
      this.#rerun = true;
      return this.#running;
    }
    const run = this.#runLoop();
    this.#running = run;
    return run;
  }

  /** Encadena rondas mientras lleguen ediciones durante la actual. */
  async #runLoop(): Promise<void> {
    try {
      do {
        this.#rerun = false;
        try {
          await this.#doSync();
        } catch (error) {
          this.#recordSyncFailure(error);
        }
      } while (this.#rerun);
    } finally {
      this.#running = null;
    }
  }

  /** Pide una sincronización sin solaparla y sin dejar rechazos sin capturar. */
  #requestSync(): Promise<void> {
    return this.#sync().catch((error: unknown) => {
      this.#recordSyncFailure(error);
    });
  }

  #recordSyncFailure(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Memento: fallo en la sincronización: ${message}`);
    this.#errors = [{ calendarId: null, kind: 'protocol', message }];
    this.#state = 'error';
    this.#lastSync = this.#env.now();
    this.#emit();
  }

  async #doSync(): Promise<void> {
    this.#state = 'syncing';
    this.#emit();
    let report: SyncReport;
    try {
      report = await this.#engine.syncAll(this.#data.calendars);
    } catch (error) {
      this.#errors = [{
        calendarId: null,
        kind: 'protocol',
        message: error instanceof Error ? error.message : String(error),
      }];
      this.#state = 'error';
      this.#lastSync = this.#env.now();
      this.#emit();
      return;
    }
    await this.#applyReport(report);
  }

  async #applyReport(report: SyncReport): Promise<void> {
    this.#errors = [];
    let settingsDirty = false;
    let conflictsDirty = false;
    for (const result of report.results) {
      const cal = this.#data.calendars.find((candidate) => candidate.id === result.calendarId);
      if (result.info !== null && cal !== undefined) {
        if (result.info.displayName !== null && !cal.localOverrides.includes('name') && cal.name !== result.info.displayName) {
          cal.name = result.info.displayName;
          settingsDirty = true;
        }
        if (result.info.color !== null && !cal.localOverrides.includes('color') && cal.color !== result.info.color) {
          cal.color = result.info.color;
          settingsDirty = true;
        }
        if (cal.readOnly !== result.info.readOnly) {
          cal.readOnly = result.info.readOnly;
          settingsDirty = true;
        }
      }
      for (const error of result.errors) {
        this.#errors.push(error);
        if (error.kind === 'auth' && cal?.accountId != null) this.#authFailed.add(cal.accountId);
      }
      for (const conflict of result.conflicts) {
        this.#conflicts.push(conflict);
        conflictsDirty = true;
      }
    }
    if (settingsDirty) await this.#persistSettings();
    if (conflictsDirty) await this.#persistConflicts();
    this.#state = report.offline ? 'offline' : (this.#errors.length > 0 ? 'error' : 'idle');
    this.#lastSync = this.#env.now();
    this.#emit();
  }

  #armSyncTimer(): void {
    if (this.#syncTimer !== null) {
      clearTimeout(this.#syncTimer);
      this.#syncTimer = null;
    }
    if (!this.#started) return;
    this.#syncTimer = setTimeout(() => {
      this.#syncTimer = null;
      this.#requestSync();
      this.#armSyncTimer();
    }, this.#data.settings.syncIntervalMinutes * 60_000);
  }

  /** Calendario local (sin cuenta): lee y escribe solo la caché, sin red. */
  #localProvider(cal: CalendarConfig): Provider {
    const cache = this.#cache;
    return {
      writable: !cal.readOnly,
      info: async () => ({
        displayName: cal.name,
        color: cal.color,
        ctag: null,
        readOnly: cal.readOnly,
        isCalendar: true,
      }),
      listEtags: async () => new Map(
        Object.entries(cache.get(cal.id).resources).map(([href, res]) => [href, res.etag]),
      ),
      fetch: async (hrefs) => {
        const resources = cache.get(cal.id).resources;
        return hrefs.flatMap((href) => {
          const res = resources[href];
          return res === undefined ? [] : [res];
        });
      },
      put: async () => '',
      remove: async () => {},
      setProperties: async () => true,
    };
  }

  #existingUids(): Set<string> {
    const uids = new Set<string>();
    for (const cal of this.#data.calendars) {
      for (const res of Object.values(this.#cache.get(cal.id).resources)) {
        try {
          uids.add(uidOf(res.ics));
        } catch (error) {
          if (!(error instanceof IcsError)) throw error;
        }
      }
    }
    return uids;
  }

  #providerFor(cal: CalendarConfig): Provider {
    if (cal.kind === 'ics') return icsProvider(this.#env.http, cal);
    if (cal.kind === 'caldav' && cal.accountId === null) return this.#localProvider(cal);
    const account = cal.accountId === null
      ? undefined
      : this.#data.accounts.find((candidate) => candidate.id === cal.accountId);
    if (account === undefined) {
      throw new DavError('auth', cal.url, null, t('No se encontró la cuenta de «{name}».', { name: cal.name }));
    }
    const secret = this.#secrets.get(account.id);
    if (secret === null) {
      throw new DavError('auth', cal.url, null,
        t('Falta la contraseña de «{label}»; escríbela en Ajustes.', { label: account.label }));
    }
    if (account.kind === 'caldav') {
      return calDavProvider(this.#env.http, cal, async () => basicAuth(account.username, secret));
    }
    const tokens = tokensOf(secret, account);
    const keeper = new TokenKeeper(
      this.#env.http,
      { clientId: this.#data.settings.googleClientId ?? '', clientSecret: this.#data.settings.googleClientSecret },
      tokens,
      () => this.#env.now(),
      (next) => {
        this.#secrets.set(account.id, JSON.stringify(next)).catch((error: unknown) => {
          console.error(
            `Memento: no se pudieron guardar los permisos de «${account.label}»: `
            + `${error instanceof Error ? error.message : String(error)}`,
          );
        });
      },
    );
    return calDavProvider(this.#env.http, cal, () => keeper.authorization());
  }

  // --- Estado ------------------------------------------------------------

  #snapshot(): AppSnapshot {
    return {
      settings: this.#data.settings,
      accounts: this.#data.accounts,
      calendars: this.#data.calendars,
      sync: {
        state: this.#state,
        lastSync: this.#lastSync,
        pending: this.#outbox.size(),
        errors: this.#errors,
        conflicts: this.#conflicts,
      },
      needsPassword: this.#needsPassword(),
    };
  }

  #needsPassword(): string[] {
    const ids: string[] = [];
    for (const account of this.#data.accounts) {
      if (!this.#secrets.has(account.id) || this.#authFailed.has(account.id)) ids.push(account.id);
    }
    return ids;
  }

  #emit(): void {
    const snapshot = this.#snapshot();
    for (const listener of [...this.#listeners]) listener(snapshot);
  }

  #persistSettings(): Promise<void> {
    return this.#settingsStore.save(this.#data);
  }

  #persistConflicts(): Promise<void> {
    return writeJson(join(this.#env.dataDir, 'conflicts.json'), this.#conflicts);
  }

  #persistFired(): Promise<void> {
    return writeJson(join(this.#env.dataDir, 'alarms-fired.json'), Object.fromEntries(this.#fired));
  }

  // --- Utilidades --------------------------------------------------------

  #calendar(id: string): CalendarConfig {
    const cal = this.#data.calendars.find((candidate) => candidate.id === id);
    if (cal === undefined) throw new Error(t('No existe el calendario «{id}».', { id }));
    return cal;
  }

  #calendarConfig(
    accountId: string | null,
    kind: ProviderKind,
    discovered: DiscoveredCalendar,
    order: number,
  ): CalendarConfig {
    return {
      id: this.#newId(),
      accountId,
      kind,
      url: discovered.url,
      name: discovered.name,
      color: discovered.color,
      group: discovered.group,
      readOnly: kind === 'ics' ? true : discovered.readOnly,
      hidden: false,
      highlighted: false,
      order,
      localOverrides: [],
    };
  }

  #maxOrder(): number {
    let max = 0;
    for (const cal of this.#data.calendars) {
      if (cal.order >= max) max = cal.order + 1;
    }
    return max;
  }

  #themesDir(): string {
    return this.#data.settings.themesDir ?? join(this.#env.dataDir, 'themes');
  }

  #newId(): string {
    return hexOf(this.#env.random(16));
  }

  #clock(t: number, tz: string): string {
    const parts = zonedParts(t, tz);
    return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
  }
}
