// Factorías compartidas por las pruebas de ui-event.
import { zonedToUtc } from '@memento/core';
import type { CalendarConfig, EventDraft, Occurrence } from '@memento/core';

export const MADRID = 'Europe/Madrid';

/** Instante local en Madrid. */
export function at(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return zonedToUtc({ year, month, day, hour, minute }, MADRID);
}

export function calendar(partial: Partial<CalendarConfig> = {}): CalendarConfig {
  return {
    id: 'p',
    accountId: 'a',
    kind: 'caldav',
    url: 'https://example.com/p/',
    name: 'Personal',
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
    key: 'p|x|',
    calendarId: 'p',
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

export function draft(partial: Partial<EventDraft> = {}): EventDraft {
  const start = at(2026, 10, 9, 10, 0);
  return {
    calendarId: 'p',
    title: 'Reunión',
    allDay: false,
    start,
    end: start + 3_600_000,
    timezone: MADRID,
    location: '',
    description: '',
    status: 'confirmed',
    alarms: [],
    recurrence: null,
    ...partial,
  };
}

export function rect(): DOMRect {
  return new DOMRect(10, 10, 100, 22);
}
