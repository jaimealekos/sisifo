// Canales IPC y validación de los argumentos que cruzan del renderer al proceso principal.
// No importa `electron`: se prueba con Node a secas. Mensaje único:
// «Petición no válida: <campo>.»

import type {
  Alarm,
  CalDavCredentials,
  CalendarPatch,
  CalendarGroup,
  DiscoveredCalendar,
  EditMode,
  EventDraft,
  EventStatus,
  OccurrenceRef,
  RecurrenceRule,
  Settings,
  TimeRange,
  Weekday,
} from '@memento/core';
import type { CommandName, WindowAction } from '@memento/app/platform';
import { t } from './i18n/index.ts';

/** Canales renderer → main con respuesta. */
export const INVOKE_CHANNELS = [
  'getSnapshot',
  'getOccurrences',
  'getMonthDensity',
  'search',
  'getDraft',
  'createEvent',
  'updateEvent',
  'moveEvent',
  'deleteEvent',
  'moveToCalendar',
  'undo',
  'reapplyConflict',
  'dismissConflict',
  'syncNow',
  'discoverCalDav',
  'addCalDavCalendars',
  'setAccountPassword',
  'addGoogleAccount',
  'addGoogleCalendars',
  'addIcsSubscription',
  'updateCalendar',
  'removeCalendar',
  'showOnly',
  'updateSettings',
  'listSkins',
  'readSkin',
  'importIcs',
  'importTarget',
  'exportIcs',
  'rendererReady',
  'openTargetDone',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Canales main → renderer por eventos. */
export const EVENT_CHANNELS = ['snapshot', 'command', 'maximized'] as const;

export type EventChannel = (typeof EVENT_CHANNELS)[number];

/** Acciones de ventana (send, sin respuesta). */
export const WINDOW_CHANNELS: readonly WindowAction[] = ['minimize', 'maximize', 'close'];

/** Error de argumento inválido, listo para mostrar. */
export function invalid(field: string): never {
  throw new Error(t('Petición no válida: {field}.', { field }));
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

export function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') invalid(field);
  return value;
}

export function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(field);
  return value;
}

export function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') invalid(field);
  return value;
}

/** Entero dentro de un rango cerrado; fuera o no entero → «Petición no válida». */
export function asIntInRange(value: unknown, min: number, max: number, field: string): number {
  const n = asNumber(value, field);
  if (!Number.isInteger(n) || n < min || n > max) invalid(field);
  return n;
}

/** Color `#rrggbb` (6 dígitos hexadecimales). */
export function asColor(value: unknown, field: string): string {
  const color = asString(value, field);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) invalid(field);
  return color;
}

export function asStringOrNull(value: unknown, field: string): string | null {
  if (value === null) return null;
  return asString(value, field);
}

export function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item) => asString(item, field));
}

export function asTimeRange(value: unknown, field: string): TimeRange {
  const record = asRecord(value, field);
  return { start: asNumber(record['start'], `${field}.start`), end: asNumber(record['end'], `${field}.end`) };
}

export function asOccurrenceRef(value: unknown, field: string): OccurrenceRef {
  const record = asRecord(value, field);
  return {
    calendarId: asString(record['calendarId'], `${field}.calendarId`),
    href: asString(record['href'], `${field}.href`),
    recurrenceId: asStringOrNull(record['recurrenceId'], `${field}.recurrenceId`),
  };
}

export function asEditMode(value: unknown, field: string): EditMode {
  if (value !== 'single' && value !== 'following' && value !== 'all') invalid(field);
  return value;
}

const EVENT_STATUSES: readonly EventStatus[] = ['confirmed', 'tentative', 'cancelled'];
const WEEKDAYS: readonly Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const DEFAULT_VIEWS: readonly Settings['defaultView'][] = ['month', 'week', 'day', 'agenda'];

function asAlarm(value: unknown, field: string): Alarm {
  const record = asRecord(value, field);
  return { minutesBefore: asNumber(record['minutesBefore'], `${field}.minutesBefore`) };
}

function asWeekday(value: unknown, field: string): Weekday {
  if (!(WEEKDAYS as readonly unknown[]).includes(value)) invalid(field);
  return value as Weekday;
}

function asBySetPos(value: unknown, field: string): NonNullable<RecurrenceRule['bySetPos']> {
  const record = asRecord(value, field);
  return {
    pos: asNumber(record['pos'], `${field}.pos`),
    day: asWeekday(record['day'], `${field}.day`),
  };
}

function asRecurrence(value: unknown, field: string): RecurrenceRule {
  const record = asRecord(value, field);
  const freq = record['freq'];
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') invalid(`${field}.freq`);
  const byDay = Array.isArray(record['byDay'])
    ? record['byDay'].map((day) => asWeekday(day, `${field}.byDay`))
    : invalid(`${field}.byDay`);
  const bySetPos = record['bySetPos'] === null ? null : asBySetPos(record['bySetPos'], `${field}.bySetPos`);
  return {
    freq,
    interval: asNumber(record['interval'], `${field}.interval`),
    byDay,
    byMonthDay: record['byMonthDay'] === null ? null : asNumber(record['byMonthDay'], `${field}.byMonthDay`),
    bySetPos,
    until: record['until'] === null ? null : asNumber(record['until'], `${field}.until`),
    count: record['count'] === null ? null : asNumber(record['count'], `${field}.count`),
    raw: asStringOrNull(record['raw'], `${field}.raw`),
  };
}

export function asEventDraft(value: unknown, field: string): EventDraft {
  const record = asRecord(value, field);
  const status = record['status'];
  if (!(EVENT_STATUSES as readonly unknown[]).includes(status)) invalid(`${field}.status`);
  const alarms = Array.isArray(record['alarms'])
    ? record['alarms'].map((alarm) => asAlarm(alarm, `${field}.alarms`))
    : invalid(`${field}.alarms`);
  return {
    calendarId: asString(record['calendarId'], `${field}.calendarId`),
    title: asString(record['title'], `${field}.title`),
    allDay: asBoolean(record['allDay'], `${field}.allDay`),
    start: asNumber(record['start'], `${field}.start`),
    end: asNumber(record['end'], `${field}.end`),
    timezone: asString(record['timezone'], `${field}.timezone`),
    location: asString(record['location'], `${field}.location`),
    description: asString(record['description'], `${field}.description`),
    status: status as EventStatus,
    alarms,
    recurrence: record['recurrence'] === null ? null : asRecurrence(record['recurrence'], `${field}.recurrence`),
  };
}

export function asCalDavCredentials(value: unknown, field: string): CalDavCredentials {
  const record = asRecord(value, field);
  return {
    username: asString(record['username'], `${field}.username`),
    password: asString(record['password'], `${field}.password`),
  };
}

const CALENDAR_GROUPS: readonly CalendarGroup[] = ['mine', 'shared'];

export function asDiscoveredCalendars(value: unknown, field: string): DiscoveredCalendar[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item) => {
    const record = asRecord(item, field);
    const group = record['group'];
    if (!(CALENDAR_GROUPS as readonly unknown[]).includes(group)) invalid(`${field}.group`);
    return {
      url: asString(record['url'], `${field}.url`),
      name: asString(record['name'], `${field}.name`),
      color: asColor(record['color'], `${field}.color`),
      readOnly: asBoolean(record['readOnly'], `${field}.readOnly`),
      group: group as CalendarGroup,
    };
  });
}

/** Entrada de `discoverCalDav`: credenciales y las URLs a comprobar. */
export function asDiscoverInput(value: unknown, field: string): CalDavCredentials & { urls: string[] } {
  const record = asRecord(value, field);
  return { ...asCalDavCredentials(record, field), urls: asStringArray(record['urls'], `${field}.urls`) };
}

/** Entrada de `addCalDavCalendars`: credenciales y los calendarios elegidos. */
export function asAddCalDavInput(
  value: unknown,
  field: string,
): CalDavCredentials & { calendars: DiscoveredCalendar[] } {
  const record = asRecord(value, field);
  return {
    ...asCalDavCredentials(record, field),
    calendars: asDiscoveredCalendars(record['calendars'], `${field}.calendars`),
  };
}

export function asCalendarPatch(value: unknown, field: string): CalendarPatch {
  const record = asRecord(value, field);
  const patch: CalendarPatch = {};
  if ('name' in record) patch.name = asString(record['name'], `${field}.name`);
  if ('color' in record) patch.color = asColor(record['color'], `${field}.color`);
  if ('hidden' in record) patch.hidden = asBoolean(record['hidden'], `${field}.hidden`);
  if ('highlighted' in record) patch.highlighted = asBoolean(record['highlighted'], `${field}.highlighted`);
  if ('order' in record) patch.order = asNumber(record['order'], `${field}.order`);
  if ('group' in record) {
    const group = record['group'];
    if (!(CALENDAR_GROUPS as readonly unknown[]).includes(group)) invalid(`${field}.group`);
    patch.group = group as CalendarGroup;
  }
  return patch;
}

export function asSettingsPatch(value: unknown, field: string): Partial<Settings> {
  const record = asRecord(value, field);
  const patch: Partial<Settings> = {};
  if ('skin' in record) patch.skin = asStringOrNull(record['skin'], `${field}.skin`);
  if ('themesDir' in record) patch.themesDir = asStringOrNull(record['themesDir'], `${field}.themesDir`);
  if ('syncIntervalMinutes' in record) {
    patch.syncIntervalMinutes = asIntInRange(record['syncIntervalMinutes'], 1, 120, `${field}.syncIntervalMinutes`);
  }
  if ('weekNumbers' in record) patch.weekNumbers = asBoolean(record['weekNumbers'], `${field}.weekNumbers`);
  if ('startWithWindows' in record) {
    patch.startWithWindows = asBoolean(record['startWithWindows'], `${field}.startWithWindows`);
  }
  if ('notifications' in record) patch.notifications = asBoolean(record['notifications'], `${field}.notifications`);
  if ('portableSecrets' in record) {
    patch.portableSecrets = asBoolean(record['portableSecrets'], `${field}.portableSecrets`);
  }
  if ('defaultView' in record) {
    const view = record['defaultView'];
    if (!(DEFAULT_VIEWS as readonly unknown[]).includes(view)) invalid(`${field}.defaultView`);
    patch.defaultView = view as Settings['defaultView'];
  }
  if ('defaultCalendarId' in record) {
    patch.defaultCalendarId = asStringOrNull(record['defaultCalendarId'], `${field}.defaultCalendarId`);
  }
  if ('defaultAlarmMinutes' in record) {
    patch.defaultAlarmMinutes = record['defaultAlarmMinutes'] === null
      ? null
      : asIntInRange(record['defaultAlarmMinutes'], 0, 10_080, `${field}.defaultAlarmMinutes`);
  }
  if ('googleClientId' in record) {
    patch.googleClientId = asStringOrNull(record['googleClientId'], `${field}.googleClientId`);
  }
  if ('googleClientSecret' in record) {
    patch.googleClientSecret = asStringOrNull(record['googleClientSecret'], `${field}.googleClientSecret`);
  }
  if ('sidebarCollapsed' in record) {
    patch.sidebarCollapsed = asBoolean(record['sidebarCollapsed'], `${field}.sidebarCollapsed`);
  }
  if ('zoom' in record) patch.zoom = asIntInRange(record['zoom'], 80, 200, `${field}.zoom`);
  return patch;
}

export function asCommand(value: unknown, field: string): CommandName {
  if (value !== 'new-event' && value !== 'today' && value !== 'sync' && value !== 'add-calendar') invalid(field);
  return value;
}

// --- Validación por canal y sobre de resultado ----------------------------

type ArgsValidator = (args: readonly unknown[]) => unknown[];

/** Valida y normaliza los argumentos de cada canal `invoke`, en el orden del contrato. */
const ARG_VALIDATORS: Record<InvokeChannel, ArgsValidator> = {
  getSnapshot: () => [],
  getOccurrences: (args) => [asTimeRange(args[0], 'range')],
  getMonthDensity: (args) => [asTimeRange(args[0], 'range')],
  search: (args) => [asString(args[0], 'query')],
  getDraft: (args) => [asOccurrenceRef(args[0], 'ref')],
  createEvent: (args) => [asEventDraft(args[0], 'draft')],
  updateEvent: (args) => [
    asOccurrenceRef(args[0], 'ref'),
    asEventDraft(args[1], 'draft'),
    asEditMode(args[2], 'mode'),
  ],
  moveEvent: (args) => [
    asOccurrenceRef(args[0], 'ref'),
    asNumber(args[1], 'start'),
    asNumber(args[2], 'end'),
    asEditMode(args[3], 'mode'),
  ],
  deleteEvent: (args) => [asOccurrenceRef(args[0], 'ref'), asEditMode(args[1], 'mode')],
  moveToCalendar: (args) => [asOccurrenceRef(args[0], 'ref'), asString(args[1], 'calendarId')],
  undo: () => [],
  reapplyConflict: (args) => [asString(args[0], 'conflictId')],
  dismissConflict: (args) => [asString(args[0], 'conflictId')],
  syncNow: () => [],
  discoverCalDav: (args) => [asDiscoverInput(args[0], 'input')],
  addCalDavCalendars: (args) => [asAddCalDavInput(args[0], 'input')],
  setAccountPassword: (args) => [asString(args[0], 'accountId'), asString(args[1], 'password')],
  addGoogleAccount: () => [],
  addGoogleCalendars: (args) => [asString(args[0], 'accountId'), asDiscoveredCalendars(args[1], 'calendars')],
  addIcsSubscription: (args) => [asString(args[0], 'url'), asString(args[1], 'name')],
  updateCalendar: (args) => [asString(args[0], 'id'), asCalendarPatch(args[1], 'patch')],
  removeCalendar: (args) => [asString(args[0], 'id')],
  showOnly: (args) => [asString(args[0], 'id')],
  updateSettings: (args) => [asSettingsPatch(args[0], 'patch')],
  listSkins: () => [],
  readSkin: (args) => [asString(args[0], 'name')],
  importIcs: (args) => [asString(args[0], 'calendarId'), asStringOrNull(args[1], 'filePath')],
  importTarget: (args) => [
    asString(args[0], 'calendarId'),
    asString(args[1], 'filePath'),
    asStringArray(args[2], 'skipUids'),
  ],
  exportIcs: (args) => [asString(args[0], 'calendarId')],
  rendererReady: () => [],
  openTargetDone: () => [],
};

/** Valida los argumentos de un canal `invoke`; inválido → «Petición no válida: <campo>.». */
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
