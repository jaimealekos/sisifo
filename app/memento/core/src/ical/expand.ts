// Expansión de recursos iCalendar a ocurrencias en un intervalo.

import ICAL from 'ical.js';
import type { CalendarConfig, Occurrence, StoredResource, TimeRange } from '../model.ts';
import { addDays } from '../time.ts';
import {
  type ICalComponent,
  type ICalTime,
  alarmsOf,
  epochOfTime,
  exceptionsOf,
  masterOf,
  rangeOfComponent,
  rootFromIcs,
  stampOfProperty,
  stampOfTime,
  statusOf,
  textOf,
  timeOf,
  titleOf,
  tzidOf,
  veventsOf,
} from './internal.ts';

const MAX_ITERATIONS = 5000;
// Las ocurrencias anteriores al rango se saltan sin consumir MAX_ITERATIONS, así que
// ese salto también necesita su propio tope (p. ej. FREQ=SECONDLY que empieza años antes).
const MAX_SKIP_ITERATIONS = 20_000;
const warned = new Set<string>();

function warnOnce(href: string, message: string): void {
  if (warned.has(href)) return;
  warned.add(href);
  console.warn(message);
}

interface Details {
  startDate: ICalTime;
  endDate: ICalTime;
  item: { component: ICalComponent };
}

function overlaps(start: number, end: number, range: TimeRange): boolean {
  return start < range.end && end > range.start;
}

/** Instantes excluidos por los EXDATE del componente, comparados por epoch. */
function exdateEpochs(comp: ICalComponent, displayTz: string, root: ICalComponent): Set<number> {
  const excluded = new Set<number>();
  for (const prop of comp.getAllProperties('exdate')) {
    const tzid = tzidOf(prop);
    for (const value of prop.getValues()) {
      if (value instanceof ICAL.Time) excluded.add(epochOfTime(value, tzid, displayTz, root));
    }
  }
  return excluded;
}

/** Excepciones indexadas por el instante de su RECURRENCE-ID. */
function exceptionEpochs(root: ICalComponent, displayTz: string): Map<number, ICalComponent> {
  const byEpoch = new Map<number, ICalComponent>();
  for (const exception of exceptionsOf(root)) {
    const ridProp = exception.getFirstProperty('recurrence-id');
    const time = timeOf(ridProp);
    if (time === null) continue;
    byEpoch.set(epochOfTime(time, tzidOf(ridProp), displayTz, root), exception);
  }
  return byEpoch;
}

/**
 * Ocurrencias del recurso que se solapan con range (start < range.end && end > range.start),
 * ordenadas por start. No lanza: ante un recurso ilegible avisa una vez y devuelve [].
 */
export function expandResource(
  cal: CalendarConfig,
  res: StoredResource,
  range: TimeRange,
  displayTz: string,
): Occurrence[] {
  let root: ICalComponent;
  try {
    root = rootFromIcs(res.ics, res.href);
  } catch (error) {
    warnOnce(res.href, error instanceof Error ? error.message : String(error));
    return [];
  }

  const occurrences: Occurrence[] = [];
  try {
    const master = masterOf(root);
    if (master === null) {
      for (const vevent of veventsOf(root)) {
        const itemTzid = tzidOf(vevent.getFirstProperty('dtstart'));
        const componentRange = rangeOfComponent(vevent, displayTz, root);
        if (!overlaps(componentRange.start, componentRange.end, range)) continue;
        occurrences.push(
          build(cal, res, String(vevent.getFirstPropertyValue('uid') ?? ''), vevent, componentRange.start, componentRange.end, componentRange.allDay, null, false, itemTzid),
        );
      }
    } else {
      const uid = String(master.getFirstPropertyValue('uid') ?? '');
      const event = new ICAL.Event(master);
      if (!event.isRecurring()) {
        const componentRange = rangeOfComponent(master, displayTz, root);
        if (overlaps(componentRange.start, componentRange.end, range)) {
          occurrences.push(
            build(cal, res, uid, master, componentRange.start, componentRange.end, componentRange.allDay, null, false, tzidOf(master.getFirstProperty('dtstart'))),
          );
        }
      } else {
        expandRecurring(cal, res, uid, root, master, event, range, displayTz, occurrences);
      }
    }
  } catch (error) {
    warnOnce(res.href, error instanceof Error ? error.message : String(error));
    return [];
  }

  return occurrences.sort((a, b) => a.start - b.start);
}

function expandRecurring(
  cal: CalendarConfig,
  res: StoredResource,
  uid: string,
  root: ICalComponent,
  master: ICalComponent,
  event: InstanceType<typeof ICAL.Event>,
  range: TimeRange,
  displayTz: string,
  occurrences: Occurrence[],
): void {
  const masterTzid = tzidOf(master.getFirstProperty('dtstart'));
  const excluded = exdateEpochs(master, displayTz, root);
  const exceptions = exceptionEpochs(root, displayTz);
  const emitted = new Set<string>();
  const iterator = event.iterator();
  const masterRange = rangeOfComponent(master, displayTz, root);
  const masterDuration = masterRange.end - masterRange.start;

  let next: ICalTime | null = iterator.next();
  // Se saltan las ocurrencias que terminan antes del rango sin consumir el límite de
  // seguridad. Una ocurrencia que empieza antes pero solapa el rango no se descarta.
  let skipped = 0;
  while (
    next !== null &&
    next !== undefined &&
    epochOfTime(next, masterTzid, displayTz, root) + masterDuration <= range.start
  ) {
    skipped += 1;
    if (skipped > MAX_SKIP_ITERATIONS) {
      warnOnce(res.href, `Se truncó la expansión de ${res.href}: demasiadas ocurrencias anteriores al rango.`); // sin traducir
      return;
    }
    next = iterator.next();
  }

  let count = 0;
  // Límite de seguridad: solo cuentan las iteraciones dentro del rango. Si se trunca,
  // se devuelven las ocurrencias ya calculadas (la expansión queda incompleta).
  while (next !== null && next !== undefined && count < MAX_ITERATIONS) {
    count += 1;
    const original = epochOfTime(next, masterTzid, displayTz, root);
    if (original >= range.end) break;
    const recurrenceId = stampOfTime(next, masterTzid, displayTz, root);
    if (excluded.has(original)) {
      next = iterator.next();
      continue;
    }

    const exception = exceptions.get(original);
    let component: ICalComponent;
    let start: number;
    let end: number;
    let allDay: boolean;
    let itemTzid: string | null;
    if (exception !== undefined) {
      const exceptionRange = rangeOfComponent(exception, displayTz, root);
      component = exception;
      start = exceptionRange.start;
      end = exceptionRange.end;
      allDay = exceptionRange.allDay;
      itemTzid = tzidOf(exception.getFirstProperty('dtstart')) ?? masterTzid;
    } else {
      const details = event.getOccurrenceDetails(next) as unknown as Details;
      component = details.item.component;
      itemTzid = tzidOf(component.getFirstProperty('dtstart')) ?? masterTzid;
      allDay = details.startDate.isDate;
      start = epochOfTime(details.startDate, itemTzid, displayTz, root);
      end = epochOfTime(details.endDate, itemTzid, displayTz, root);
      if (end <= start) end = allDay ? addDays(start, 1, displayTz) : start;
    }

    if (overlaps(start, end, range)) {
      occurrences.push(build(cal, res, uid, component, start, end, allDay, recurrenceId, true, itemTzid));
      emitted.add(recurrenceId);
    }
    next = iterator.next();
  }

  // Excepciones cuyo RECURRENCE-ID quedó fuera del bucle (p. ej. posterior al rango)
  // pero cuyo horario real cae dentro: se añaden aparte para no perderlas.
  for (const exception of exceptions.values()) {
    const recurrenceId = stampOfProperty(exception.getFirstProperty('recurrence-id'), displayTz, root);
    if (recurrenceId === null || emitted.has(recurrenceId)) continue;
    const exceptionRange = rangeOfComponent(exception, displayTz, root);
    if (!overlaps(exceptionRange.start, exceptionRange.end, range)) continue;
    const itemTzid = tzidOf(exception.getFirstProperty('dtstart')) ?? masterTzid;
    occurrences.push(
      build(cal, res, uid, exception, exceptionRange.start, exceptionRange.end, exceptionRange.allDay, recurrenceId, true, itemTzid),
    );
    emitted.add(recurrenceId);
  }
}

function build(
  cal: CalendarConfig,
  res: StoredResource,
  uid: string,
  comp: ICalComponent,
  start: number,
  end: number,
  allDay: boolean,
  recurrenceId: string | null,
  isRecurring: boolean,
  timezone: string | null,
): Occurrence {
  return {
    key: `${cal.id}|${res.href}|${recurrenceId ?? ''}`,
    calendarId: cal.id,
    href: res.href,
    uid,
    recurrenceId,
    isRecurring,
    title: titleOf(comp),
    location: textOf(comp, 'location'),
    description: textOf(comp, 'description'),
    allDay,
    start,
    end,
    timezone,
    status: statusOf(comp),
    alarms: alarmsOf(comp),
    color: cal.color,
    readOnly: cal.readOnly,
  };
}
