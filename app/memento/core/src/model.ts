// Tipos compartidos por todos los paquetes de Memento. Solo declaraciones.

export type ProviderKind = 'caldav' | 'google' | 'ics';
export type CalendarGroup = 'mine' | 'shared';
export type EventStatus = 'confirmed' | 'tentative' | 'cancelled';
export type EditMode = 'single' | 'following' | 'all'; // 'single' en eventos no repetidos
export type Weekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export interface TimeRange { start: number; end: number } // fin exclusivo

export interface Account {
  id: string; kind: 'caldav' | 'google'; label: string; // label: correo o usuario
  username: string; // caldav: usuario Basic; google: correo
}
export interface CalendarConfig {
  id: string; accountId: string | null; // null en suscripciones ics
  kind: ProviderKind; url: string; // url de la colección (termina en /) o del .ics
  name: string; color: string; // color '#rrggbb' en minúsculas
  group: CalendarGroup; readOnly: boolean; hidden: boolean; order: number;
  highlighted: boolean; // local: destaca sus eventos en la vista mes; la sincro no lo toca
  localOverrides: Array<'name' | 'color'>; // cambiados por el usuario y no aceptados por el servidor: la sincro no los pisa
}
export interface StoredResource { href: string; etag: string; ics: string } // href absoluto
export interface Alarm { minutesBefore: number } // solo disparadores relativos al inicio

export interface RecurrenceRule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number; // >= 1
  byDay: Weekday[]; // WEEKLY: días; vacío = día del inicio
  byMonthDay: number | null; // MONTHLY por día del mes
  bySetPos: { pos: number; day: Weekday } | null; // MONTHLY «el 2º martes» (pos -1 = último)
  until: number | null; count: number | null; // como mucho uno de los dos
  raw: string | null; // texto RRULE original si no cabe en los campos anteriores (no editable)
}

export interface Occurrence {
  key: string; // `${calendarId}|${href}|${recurrenceId ?? ''}`
  calendarId: string; href: string; uid: string;
  recurrenceId: string | null; // RECURRENCE-ID en ISO UTC ('20261012T080000Z') o fecha 'YYYYMMDD'; null si no repite
  isRecurring: boolean;
  title: string; location: string; description: string;
  allDay: boolean; start: number; end: number; timezone: string | null; // TZID original
  status: EventStatus; alarms: Alarm[];
  color: string; readOnly: boolean; // copiados del calendario
}
export interface OccurrenceRef { calendarId: string; href: string; recurrenceId: string | null }

export interface EventDraft {
  calendarId: string; title: string; allDay: boolean;
  start: number; end: number; timezone: string; // IANA, p. ej. 'Europe/Madrid'
  location: string; description: string; status: EventStatus;
  alarms: Alarm[]; recurrence: RecurrenceRule | null;
}

export interface Settings {
  skin: string | null; // null = sin skin
  themesDir: string | null; // null = %APPDATA%\Memento\themes
  syncIntervalMinutes: number; // 1..120, por defecto 5
  weekNumbers: boolean; startWithWindows: boolean; notifications: boolean;
  defaultView: 'month' | 'week' | 'day' | 'agenda';
  defaultCalendarId: string | null; defaultAlarmMinutes: number | null; // por defecto 10
  googleClientId: string | null; googleClientSecret: string | null;
  sidebarCollapsed: boolean; zoom: number; // 80..200
  /** Contraseñas con clave propia junto a los datos en vez de protegidas por Windows. */
  portableSecrets: boolean;
}
export type CalendarPatch = Partial<Pick<CalendarConfig, 'name' | 'color' | 'hidden' | 'group' | 'order' | 'highlighted'>>;

export interface CalDavCredentials { username: string; password: string }
export interface DiscoveredCalendar { url: string; name: string; color: string; readOnly: boolean; group: CalendarGroup }

export interface SyncError { calendarId: string | null; message: string; kind: 'auth' | 'network' | 'server' | 'forbidden' | 'protocol' }
export interface Conflict { id: string; calendarId: string; href: string; title: string; localIcs: string | null; at: number }
export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error';
  lastSync: number | null; pending: number; // operaciones en cola
  errors: SyncError[]; conflicts: Conflict[];
}
export interface AppSnapshot { settings: Settings; accounts: Account[]; calendars: CalendarConfig[]; sync: SyncStatus; needsPassword: string[] /* ids de cuenta sin secreto */ }
export interface UndoInfo { label: string; canUndo: boolean } // label: «Evento borrado», «Evento movido»…
