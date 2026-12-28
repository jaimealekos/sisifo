// Factorías y `window.memento` falso en memoria para las pruebas de ui-shell.
import { zonedToUtc } from '@memento/core';
import type {
  Account,
  AppSnapshot,
  CalDavCredentials,
  CalendarConfig,
  Conflict,
  DiscoveredCalendar,
  EditMode,
  EventDraft,
  Occurrence,
  OccurrenceRef,
  Settings,
  SyncStatus,
  TimeRange,
  UndoInfo,
} from '@memento/core';
import type { Command, MementoApi } from '../../src/platform.ts';

/** Zona horaria que usa App: la del sistema, la misma que resuelve `Intl`. */
export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Instante local en la zona de visualización. */
export function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, TZ);
}

export const NOW = at(2026, 10, 9, 11, 42);

export function settings(partial: Partial<Settings> = {}): Settings {
  return {
    skin: null,
    themesDir: null,
    syncIntervalMinutes: 5,
    weekNumbers: false,
    startWithWindows: false,
    notifications: true,
    defaultView: 'month',
    defaultCalendarId: null,
    defaultAlarmMinutes: 10,
    googleClientId: null,
    googleClientSecret: null,
    sidebarCollapsed: false,
    zoom: 100,
    portableSecrets: false,
    ...partial,
  };
}

export function account(partial: Partial<Account> = {}): Account {
  return { id: 'a', kind: 'caldav', label: 'usuario@dominio.com', username: 'usuario', ...partial };
}

export function calendar(partial: Partial<CalendarConfig> = {}): CalendarConfig {
  return {
    id: 'trabajo',
    accountId: 'a',
    kind: 'caldav',
    url: 'https://example.com/trabajo/',
    name: 'Trabajo',
    color: '#005de0',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 0,
    highlighted: false,
    localOverrides: [],
    ...partial,
  };
}

export function discovered(partial: Partial<DiscoveredCalendar> = {}): DiscoveredCalendar {
  return { url: 'https://example.com/nuevo/', name: 'Nuevo', color: '#14d962', readOnly: false, group: 'mine', ...partial };
}

/** Los ocho calendarios de Zoho de la especificación §1.4. */
export function zohoCalendars(): CalendarConfig[] {
  const colors = ['#edaeb6', '#14d962', '#eaae0d', '#7c777e', '#eb0000', '#005de0', '#ec4098', '#00a5e0'];
  return colors.map((color, index) =>
    calendar({
      id: `cal-${index}`,
      name: `Calendario ${index + 1}`,
      color,
      group: index < 5 ? 'mine' : 'shared',
      readOnly: index >= 5,
      order: index,
    }),
  );
}

export function occurrence(partial: Partial<Occurrence> & { start: number; end: number }): Occurrence {
  return {
    key: 'trabajo|x|',
    calendarId: 'trabajo',
    href: 'x',
    uid: 'u',
    recurrenceId: null,
    isRecurring: false,
    title: 'Evento',
    location: '',
    description: '',
    allDay: false,
    timezone: TZ,
    status: 'confirmed',
    alarms: [],
    color: '#005de0',
    readOnly: false,
    ...partial,
  };
}

export function draft(partial: Partial<EventDraft> = {}): EventDraft {
  const start = at(2026, 10, 9, 10, 0);
  return {
    calendarId: 'trabajo',
    title: 'Reunión',
    allDay: false,
    start,
    end: start + 3_600_000,
    timezone: TZ,
    location: '',
    description: '',
    status: 'confirmed',
    alarms: [],
    recurrence: null,
    ...partial,
  };
}

export function syncStatus(partial: Partial<SyncStatus> = {}): SyncStatus {
  return { state: 'idle', lastSync: null, pending: 0, errors: [], conflicts: [], ...partial };
}

export function conflict(partial: Partial<Conflict> = {}): Conflict {
  return { id: 'c1', calendarId: 'trabajo', href: 'x', title: 'Reunión', localIcs: null, at: NOW, ...partial };
}

export function snapshot(partial: Partial<AppSnapshot> = {}): AppSnapshot {
  return {
    settings: settings(),
    accounts: [account()],
    calendars: [calendar()],
    sync: syncStatus(),
    needsPassword: [],
    ...partial,
  };
}

export interface MoveCall {
  ref: OccurrenceRef;
  start: number;
  end: number;
  mode: EditMode;
}

export interface UpdateCall {
  ref: OccurrenceRef;
  draft: EventDraft;
  mode: EditMode;
}

export interface FakeApi {
  api: MementoApi;
  occurrenceCalls: TimeRange[];
  densityCalls: TimeRange[];
  updateCalls: UpdateCall[];
  moveCalls: MoveCall[];
  createCalls: EventDraft[];
  deleteCalls: Array<{ ref: OccurrenceRef; mode: EditMode }>;
  undoCount: number;
  updateSettingsCalls: Array<Partial<Settings>>;
  importIcsCalls: Array<{ calendarId: string; filePath: string | null }>;
  importTargetCalls: Array<{ calendarId: string; filePath: string; skipUids: string[] }>;
  rendererReadyCalls: number;
  openTargetDoneCalls: number;
  passwordCalls: Array<{ accountId: string; password: string }>;
  reapplyCalls: string[];
  dismissCalls: string[];
  showOnlyCalls: string[];
  googleAddCalls: Array<{ accountId: string; calendars: DiscoveredCalendar[] }>;
  googleAccountCalls: number;
  discoverCalls: Array<CalDavCredentials & { urls: string[] }>;
  addCalDavCalls: Array<CalDavCredentials & { calendars: DiscoveredCalendar[] }>;
  icsCalls: Array<{ url: string; name: string }>;
  syncCount: number;
  emit(next: AppSnapshot): void;
  emitCommand(command: Command): void;
  emitMaximized(maximized: boolean): void;
}

/** `window.memento` falso en memoria. */
export function makeApi(options: {
  snapshot: AppSnapshot;
  getSnapshot?: () => Promise<AppSnapshot>;
  occurrences?: Occurrence[] | ((range: TimeRange) => Promise<Occurrence[]>);
  draft?: EventDraft;
  updateError?: Error;
  moveError?: Error;
  pathForFile?: (file: File) => string;
  addGoogleAccount?: () => Promise<DiscoveredCalendar[]>;
  googleCalendars?: DiscoveredCalendar[];
  discoverCalDav?: (input: CalDavCredentials & { urls: string[] }) => Promise<DiscoveredCalendar[]>;
}): FakeApi {
  let current = options.snapshot;
  let snapshotSubscriber: ((s: AppSnapshot) => void) | null = null;
  let commandSubscriber: ((cmd: Command) => void) | null = null;
  let maximizedSubscriber: ((maximized: boolean) => void) | null = null;

  const fake: FakeApi = {
    api: null as unknown as MementoApi,
    occurrenceCalls: [],
    densityCalls: [],
    updateCalls: [],
    moveCalls: [],
    createCalls: [],
    deleteCalls: [],
    undoCount: 0,
    updateSettingsCalls: [],
    importIcsCalls: [],
    importTargetCalls: [],
    rendererReadyCalls: 0,
    openTargetDoneCalls: 0,
    passwordCalls: [],
    reapplyCalls: [],
    dismissCalls: [],
    showOnlyCalls: [],
    googleAddCalls: [],
    googleAccountCalls: 0,
    discoverCalls: [],
    addCalDavCalls: [],
    icsCalls: [],
    syncCount: 0,
    emit(next: AppSnapshot) {
      current = next;
      snapshotSubscriber?.(next);
    },
    emitCommand(command: Command) {
      commandSubscriber?.(command);
    },
    emitMaximized(maximized: boolean) {
      maximizedSubscriber?.(maximized);
    },
  };

  const done = (label: string): UndoInfo => ({ label, canUndo: true });

  fake.api = {
    getSnapshot: async () => (options.getSnapshot !== undefined ? options.getSnapshot() : current),
    onSnapshot: (cb) => {
      snapshotSubscriber = cb;
      return () => {
        snapshotSubscriber = null;
      };
    },
    getOccurrences: async (range) => {
      fake.occurrenceCalls.push(range);
      if (typeof options.occurrences === 'function') return options.occurrences(range);
      return options.occurrences ?? [];
    },
    getMonthDensity: async (range) => {
      fake.densityCalls.push(range);
      return {};
    },
    search: async () => [],
    getDraft: async () => options.draft ?? draft(),
    createEvent: async (d) => {
      fake.createCalls.push(d);
      return done('Evento creado');
    },
    updateEvent: async (ref, d, mode) => {
      fake.updateCalls.push({ ref, draft: d, mode });
      if (options.updateError !== undefined) throw options.updateError;
      return done('Cambios guardados');
    },
    moveEvent: async (ref, start, end, mode) => {
      fake.moveCalls.push({ ref, start, end, mode });
      if (options.moveError !== undefined) throw options.moveError;
      return done('Evento movido');
    },
    deleteEvent: async (ref, mode) => {
      fake.deleteCalls.push({ ref, mode });
      return done('Evento eliminado');
    },
    moveToCalendar: async () => done('Movido a otro calendario'),
    undo: async () => {
      fake.undoCount += 1;
      return { label: 'Deshecho', canUndo: false };
    },
    reapplyConflict: async (id) => {
      fake.reapplyCalls.push(id);
    },
    dismissConflict: async (id) => {
      fake.dismissCalls.push(id);
    },
    syncNow: async () => {
      fake.syncCount += 1;
    },
    discoverCalDav: async (input) => {
      fake.discoverCalls.push(input);
      if (options.discoverCalDav !== undefined) return options.discoverCalDav(input);
      return [];
    },
    addCalDavCalendars: async (input) => {
      fake.addCalDavCalls.push(input);
    },
    setAccountPassword: async (accountId, password) => {
      fake.passwordCalls.push({ accountId, password });
    },
    addGoogleAccount: async () => {
      fake.googleAccountCalls += 1;
      if (options.addGoogleAccount !== undefined) return options.addGoogleAccount();
      return options.googleCalendars ?? [];
    },
    addGoogleCalendars: async (accountId, calendars) => {
      fake.googleAddCalls.push({ accountId, calendars });
    },
    addIcsSubscription: async (url, name) => {
      fake.icsCalls.push({ url, name });
    },
    updateCalendar: async () => {},
    removeCalendar: async () => {},
    showOnly: async (id) => {
      fake.showOnlyCalls.push(id);
    },
    updateSettings: async (patch) => {
      fake.updateSettingsCalls.push(patch);
    },
    listSkins: async () => [],
    readSkin: async () => '',
    importIcs: async (calendarId, filePath) => {
      fake.importIcsCalls.push({ calendarId, filePath });
      return 0;
    },
    importTarget: async (calendarId, filePath, skipUids) => {
      fake.importTargetCalls.push({ calendarId, filePath, skipUids });
      return 1;
    },
    exportIcs: async () => null,
    pathForFile: (file) => (options.pathForFile !== undefined ? options.pathForFile(file) : `/ruta/${file.name}`),
    windowControl: () => {},
    onMaximizedChange: (cb) => {
      maximizedSubscriber = cb;
      return () => {
        maximizedSubscriber = null;
      };
    },
    onCommand: (cb) => {
      commandSubscriber = cb;
      return () => {
        commandSubscriber = null;
      };
    },
    rendererReady: async () => {
      fake.rendererReadyCalls += 1;
    },
    openTargetDone: async () => {
      fake.openTargetDoneCalls += 1;
    },
  };

  return fake;
}
