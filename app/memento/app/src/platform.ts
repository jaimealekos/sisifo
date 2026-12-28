// Contrato de la interfaz IPC entre el proceso principal (`host`/`main`) y el renderer.
// Solo tipos: lo escriben los módulos `host` y lo consumen los `ui-*` a través de
// `window.memento`. Los tipos compartidos se reexportan desde `@memento/core`.

import type {
  Account,
  AppSnapshot,
  CalDavCredentials,
  CalendarPatch,
  Conflict,
  DiscoveredCalendar,
  EditMode,
  EventDraft,
  EventStatus,
  Occurrence,
  OccurrenceRef,
  Settings,
  SyncError,
  SyncStatus,
  TimeRange,
  UndoInfo,
} from '@memento/core';

export type {
  Account,
  AppSnapshot,
  CalDavCredentials,
  CalendarPatch,
  Conflict,
  DiscoveredCalendar,
  EditMode,
  EventDraft,
  EventStatus,
  Occurrence,
  OccurrenceRef,
  Settings,
  SyncError,
  SyncStatus,
  TimeRange,
  UndoInfo,
};

/** Acciones de la bandeja del sistema que el renderer recibe como evento. */
export type CommandName = 'new-event' | 'today' | 'sync' | 'add-calendar';

/** Evento de un .ics que Windows ha pasado a Sísifo, tal como se enseña antes de importar. */
export interface OpenTargetEvent {
  uid: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  recurring: boolean;
  duplicate: boolean;
}

/** Contenido de un .ics para el diálogo de importación (aún sin guardar nada). */
export interface OpenTargetPreview {
  path: string;
  filename: string;
  events: OpenTargetEvent[];
}

/** Comando del proceso principal al renderer: una acción de bandeja, un recordatorio o un .ics. */
export type Command =
  | CommandName
  | { type: 'open-event'; ref: OccurrenceRef }
  | { type: 'open-target'; preview: OpenTargetPreview };

/** Acción de la barra de título propia (ventana sin marco). */
export type WindowAction = 'minimize' | 'maximize' | 'close';

/**
 * API que el preload expone como `window.memento`. Todas las funciones devuelven
 * promesas; los errores llegan como `Error` con `message` en castellano listo para mostrar.
 */
export interface MementoApi {
  getSnapshot(): Promise<AppSnapshot>;
  onSnapshot(cb: (s: AppSnapshot) => void): () => void;
  getOccurrences(range: TimeRange): Promise<Occurrence[]>;
  getMonthDensity(range: TimeRange): Promise<Record<string, string[]>>;
  search(query: string): Promise<Occurrence[]>;
  getDraft(ref: OccurrenceRef): Promise<EventDraft>;
  createEvent(draft: EventDraft): Promise<UndoInfo>;
  updateEvent(ref: OccurrenceRef, draft: EventDraft, mode: EditMode): Promise<UndoInfo>;
  moveEvent(ref: OccurrenceRef, start: number, end: number, mode: EditMode): Promise<UndoInfo>;
  deleteEvent(ref: OccurrenceRef, mode: EditMode): Promise<UndoInfo>;
  moveToCalendar(ref: OccurrenceRef, calendarId: string): Promise<UndoInfo>;
  undo(): Promise<UndoInfo | null>;
  reapplyConflict(conflictId: string): Promise<void>;
  dismissConflict(conflictId: string): Promise<void>;
  syncNow(): Promise<void>;
  discoverCalDav(input: CalDavCredentials & { urls: string[] }): Promise<DiscoveredCalendar[]>;
  addCalDavCalendars(input: CalDavCredentials & { calendars: DiscoveredCalendar[] }): Promise<void>;
  setAccountPassword(accountId: string, password: string): Promise<void>;
  addGoogleAccount(): Promise<DiscoveredCalendar[]>;
  addGoogleCalendars(accountId: string, calendars: DiscoveredCalendar[]): Promise<void>;
  addIcsSubscription(url: string, name: string): Promise<void>;
  updateCalendar(id: string, patch: CalendarPatch): Promise<void>;
  removeCalendar(id: string): Promise<void>;
  showOnly(id: string): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  listSkins(): Promise<string[]>;
  readSkin(name: string): Promise<string>;
  importIcs(calendarId: string, filePath: string | null): Promise<number>;
  importTarget(calendarId: string, filePath: string, skipUids: string[]): Promise<number>;
  exportIcs(calendarId: string): Promise<string | null>;
  /** Ruta absoluta de un `File` soltado (preload: `webUtils.getPathForFile`). */
  pathForFile(file: File): string;
  windowControl(action: WindowAction): void;
  /** Avisa del estado maximizado/restaurado de la ventana; devuelve la baja. */
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  onCommand(cb: (cmd: Command) => void): () => void;
  /** El renderer ya escucha comandos: el proceso principal puede enseñar el diálogo de un .ics. */
  rendererReady(): Promise<void>;
  /** El diálogo de importación de un .ics se ha cerrado (importado o cancelado). */
  openTargetDone(): Promise<void>;
}
