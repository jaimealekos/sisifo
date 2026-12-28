// Lectura de recursos iCalendar y construcción del borrador editable.

import ICAL from 'ical.js';
import { t } from '../i18n/index.ts';
import type { CalendarConfig, EventDraft, StoredResource } from '../model.ts';
import { addDays } from '../time.ts';
import { IcsError } from './error.ts';
import {
  type ICalComponent,
  type ICalTime,
  alarmsOf,
  epochOfTime,
  masterOf,
  occurrenceErrorMessage,
  rangeOfComponent,
  readErrorMessage,
  recurrenceRuleFrom,
  rootFromIcs,
  stampOfTime,
  statusOf,
  textOf,
  timeOf,
  tzidOf,
  veventsOf,
} from './internal.ts';

export { IcsError };

export interface LocatedOccurrence {
  occurrence: ICalTime;
  component: ICalComponent;
  start: number;
  end: number;
  allDay: boolean;
}

interface OccurrenceDetails {
  startDate: ICalTime;
  endDate: ICalTime;
  item: { component: ICalComponent };
}

/** Recurrence-id normalizado de la primera ocurrencia (DTSTART del maestro). */
export function firstRecurrenceId(root: ICalComponent, master: ICalComponent, displayTz: string): string | null {
  const time = timeOf(master.getFirstProperty('dtstart'));
  if (time === null) return null;
  return stampOfTime(time, tzidOf(master.getFirstProperty('dtstart')), displayTz, root);
}

/** Busca la ocurrencia (regular o excepción) con ese recurrence-id iterando la serie. */
export function locateOccurrence(
  root: ICalComponent,
  master: ICalComponent,
  recurrenceId: string,
  displayTz: string,
): LocatedOccurrence | null {
  const event = new ICAL.Event(master);
  if (!event.isRecurring()) return null;
  const masterTzid = tzidOf(master.getFirstProperty('dtstart'));
  const iterator = event.iterator();
  let count = 0;
  let next: ICalTime | null = null;
  while ((next = iterator.next()) !== null && next !== undefined && count < 5000) {
    count += 1;
    const stamp = stampOfTime(next, masterTzid, displayTz, root);
    if (stamp !== recurrenceId) continue;
    const details = event.getOccurrenceDetails(next) as unknown as OccurrenceDetails;
    const component = details.item.component;
    const itemTzid = tzidOf(component.getFirstProperty('dtstart')) ?? masterTzid;
    const allDay = details.startDate.isDate;
    const start = epochOfTime(details.startDate, itemTzid, displayTz, root);
    let end = epochOfTime(details.endDate, itemTzid, displayTz, root);
    if (end <= start) end = allDay ? addDays(start, 1, displayTz) : start;
    return { occurrence: next, component, start, end, allDay };
  }
  return null;
}

function draftFrom(
  comp: ICalComponent,
  root: ICalComponent,
  displayTz: string,
  calendarId: string,
  start: number,
  end: number,
  allDay: boolean,
  recurrence: EventDraft['recurrence'],
): EventDraft {
  const dtstart = comp.getFirstProperty('dtstart');
  const timezone = tzidOf(dtstart) ?? displayTz;
  return {
    calendarId,
    title: textOf(comp, 'summary'),
    allDay,
    start,
    end,
    timezone,
    location: textOf(comp, 'location'),
    description: textOf(comp, 'description'),
    status: statusOf(comp),
    alarms: alarmsOf(comp),
    recurrence,
  };
}

/** Borrador editable de una ocurrencia (recurrenceId null = maestro o evento simple). */
export function draftFor(
  cal: CalendarConfig,
  res: StoredResource,
  recurrenceId: string | null,
  displayTz: string,
): EventDraft {
  const root = rootFromIcs(res.ics, res.href);
  const master = masterOf(root);
  if (master === null) throw new IcsError(readErrorMessage(res.href, t('no contiene VEVENT')), res.href);
  const recurrence = recurrenceRuleFrom(master, displayTz, root);
  if (recurrenceId === null) {
    const range = rangeOfComponent(master, displayTz, root);
    return draftFrom(master, root, displayTz, cal.id, range.start, range.end, range.allDay, recurrence);
  }
  const masterTzid = tzidOf(master.getFirstProperty('dtstart')) ?? displayTz;
  const found = locateOccurrence(root, master, recurrenceId, masterTzid);
  if (found === null) throw new IcsError(occurrenceErrorMessage(recurrenceId), res.href);
  return draftFrom(found.component, root, displayTz, cal.id, found.start, found.end, found.allDay, recurrence);
}

/** UID del evento del texto; lanza IcsError si no hay ninguno. */
export function uidOf(ics: string): string {
  const root = rootFromIcs(ics, null);
  const master = masterOf(root) ?? veventsOf(root)[0] ?? null;
  if (master === null) throw new IcsError(readErrorMessage(null, t('no contiene VEVENT')), null);
  return String(master.getFirstPropertyValue('uid') ?? '');
}
