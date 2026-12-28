// Factorías compartidas por las pruebas de ui-views.
import { zonedToUtc } from '@memento/core';
import type { CalendarConfig, Occurrence, SyncStatus } from '@memento/core';
import type { ViewProps } from '../../src/views/index.ts';

export const MADRID = 'Europe/Madrid';

/** Instante local en Madrid. */
export function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

export const NOW = at(2026, 10, 9, 11, 42);
export const ANCHOR = at(2026, 10, 9, 12);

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
    timezone: MADRID,
    status: 'confirmed',
    alarms: [],
    color: '#005de0',
    readOnly: false,
    ...partial,
  };
}

export function syncStatus(partial: Partial<SyncStatus> = {}): SyncStatus {
  return { state: 'idle', lastSync: null, pending: 0, errors: [], conflicts: [], ...partial };
}

export function rect(): DOMRect {
  return new DOMRect(10, 10, 100, 22);
}

/** `ViewProps` por defecto para las vistas internas. */
export function viewProps(over: Partial<ViewProps> = {}): ViewProps {
  return {
    view: 'month',
    anchor: ANCHOR,
    now: NOW,
    tz: MADRID,
    occurrences: [],
    calendars: new Map([['trabajo', calendar()]]),
    weekNumbers: false,
    selected: null,
    onOpen: () => {},
    onCreate: () => {},
    onMove: () => {},
    onPickDay: () => {},
    ...over,
  };
}
