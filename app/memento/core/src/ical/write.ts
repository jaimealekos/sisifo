// Escritura: crear, editar, borrar y mover ocurrencias conservando lo no tocado.

import ICAL from 'ical.js';
import { t } from '../i18n/index.ts';
import type { EditMode, EventDraft } from '../model.ts';
import { addDays, zonedParts } from '../time.ts';
import { IcsError } from './error.ts';
import {
  type ICalComponent,
  DAY_MS,
  addExdate,
  addStampProp,
  alarmsOf,
  baseCalendarProps,
  bumpSequence,
  cloneComponent,
  dateStamp,
  ensureDraftVtimezone,
  epochOfProperty,
  epochOfTime,
  exceptionsOf,
  masterOf,
  normalizeUid,
  occurrenceErrorMessage,
  rangeOfComponent,
  readErrorMessage,
  recurrenceRuleFrom,
  rootFromIcs,
  rruleString,
  serialize,
  setDateTimeProp,
  setTextProp,
  setUtcProp,
  stampOfTime,
  statusOf,
  statusToIcs,
  textOf,
  timeOf,
  tzidOf,
  utcStamp,
} from './internal.ts';
import { firstRecurrenceId, locateOccurrence } from './parse.ts';

export interface EditResult {
  ics: string;
  newSeries: { uid: string; ics: string } | null;
}

interface DraftOptions {
  withRecurrence: boolean;
  bumpSequence: boolean;
}

function addAlarm(comp: ICalComponent, minutesBefore: number, title: string): void {
  const minutes = Math.max(0, Math.round(minutesBefore));
  const trigger = `-PT${minutes}M`;
  const valarm = new ICAL.Component([
    'valarm',
    [
      ['action', {}, 'text', 'DISPLAY'],
      ['trigger', {}, 'duration', trigger],
      ['description', {}, 'text', title],
    ],
    [],
  ]);
  comp.addSubcomponent(valarm);
}

function applyDraft(comp: ICalComponent, draft: EventDraft, now: number, options: DraftOptions): void {
  setTextProp(comp, 'summary', draft.title);
  setTextProp(comp, 'location', draft.location);
  setTextProp(comp, 'description', draft.description);
  setTextProp(comp, 'status', statusToIcs(draft.status));
  setDateTimeProp(comp, 'dtstart', draft.start, draft.timezone, draft.allDay);
  setDateTimeProp(comp, 'dtend', draft.end, draft.timezone, draft.allDay);
  comp.removeAllSubcomponents('valarm');
  for (const alarm of draft.alarms) addAlarm(comp, alarm.minutesBefore, draft.title);
  comp.removeAllProperties('rrule');
  if (options.withRecurrence && draft.recurrence !== null) {
    comp.addProperty(ICAL.Property.fromString(`RRULE:${rruleString(draft.recurrence, draft.allDay, draft.timezone)}`));
  }
  setUtcProp(comp, 'dtstamp', now);
  setUtcProp(comp, 'last-modified', now);
  if (options.bumpSequence) bumpSequence(comp);
}

function shiftDateTimeProp(comp: ICalComponent, name: string, delta: number, displayTz: string, root: ICalComponent): void {
  const prop = comp.getFirstProperty(name);
  if (prop === null) return;
  const time = timeOf(prop);
  if (time === null) return;
  const tzid = tzidOf(prop) ?? displayTz;
  const epoch = epochOfTime(time, tzid, displayTz, root);
  if (time.isDate) {
    setDateTimeProp(comp, name, addDays(epoch, Math.round(delta / DAY_MS), tzid), tzid, true);
  } else {
    setDateTimeProp(comp, name, epoch + delta, tzid, false);
  }
}

function setStampFromEpoch(comp: ICalComponent, name: string, epoch: number, likeIsDate: boolean, displayTz: string): void {
  addStampProp(comp, name, likeIsDate ? dateStamp(epoch, displayTz) : utcStamp(epoch));
}

/** Desplaza una excepción el mismo delta que el maestro. */
function shiftOneException(ex: ICalComponent, root: ICalComponent, delta: number, displayTz: string): void {
  const ridProp = ex.getFirstProperty('recurrence-id');
  const ridTime = timeOf(ridProp);
  const dtstart = epochOfProperty(ex.getFirstProperty('dtstart'), displayTz, root);
  const rid = epochOfProperty(ridProp, displayTz, root);
  if (dtstart === null || rid === null || ridTime === null) return;
  if (Math.abs(dtstart - rid) > 1000) {
    // La excepción tenía hora propia: solo cambia su RECURRENCE-ID.
    setStampFromEpoch(ex, 'recurrence-id', rid + delta, ridTime.isDate, displayTz);
  } else {
    shiftDateTimeProp(ex, 'dtstart', delta, displayTz, root);
    shiftDateTimeProp(ex, 'dtend', delta, displayTz, root);
    setStampFromEpoch(ex, 'recurrence-id', rid + delta, ridTime.isDate, displayTz);
  }
}

/** Desplaza las excepciones el mismo delta que el maestro. */
function shiftExceptions(root: ICalComponent, delta: number, displayTz: string): void {
  for (const ex of exceptionsOf(root)) shiftOneException(ex, root, delta, displayTz);
}

function setUntil(master: ICalComponent, targetMs: number, targetIsDate: boolean, tzid: string): void {
  const prop = master.getFirstProperty('rrule');
  if (prop === null) return;
  const recur = prop.getFirstValue();
  if (!(recur instanceof ICAL.Recur)) return;
  recur.count = null;
  if (targetIsDate) {
    const before = zonedParts(addDays(targetMs, -1, tzid), tzid);
    recur.until = ICAL.Time.fromData({ year: before.year, month: before.month, day: before.day, isDate: true });
  } else {
    recur.until = ICAL.Time.fromJSDate(new Date(targetMs - 1000), true);
  }
  master.removeAllProperties('rrule');
  master.addProperty(ICAL.Property.fromString(`RRULE:${recur.toString()}`));
}

interface MovedExdate {
  epoch: number;
  isDate: boolean;
}

/** Quita los EXDATE posteriores al corte y devuelve sus instantes. */
function takeLaterExdates(comp: ICalComponent, targetMs: number, displayTz: string, root: ICalComponent): MovedExdate[] {
  const kept: string[] = [];
  const moved: MovedExdate[] = [];
  for (const prop of comp.getAllProperties('exdate')) {
    const tzid = tzidOf(prop);
    for (const value of prop.getValues()) {
      if (!(value instanceof ICAL.Time)) continue;
      const epoch = epochOfTime(value, tzid, displayTz, root);
      if (epoch >= targetMs) moved.push({ epoch, isDate: value.isDate });
      else kept.push(stampOfTime(value, tzid, displayTz, root));
    }
  }
  comp.removeAllProperties('exdate');
  for (const stamp of kept) addExdate(comp, stamp);
  return moved;
}

/** Reañade un EXDATE desplazado por el mismo delta que la serie nueva. */
function addMovedExdate(comp: ICalComponent, exdate: MovedExdate, delta: number, displayTz: string): void {
  const epoch = exdate.epoch + delta;
  addExdate(comp, exdate.isDate ? dateStamp(epoch, displayTz) : utcStamp(epoch));
}

/** Desplaza todos los EXDATE del maestro el mismo delta que la serie (mode 'all'). */
function shiftExdates(comp: ICalComponent, delta: number, displayTz: string, root: ICalComponent): void {
  const shifted: MovedExdate[] = [];
  for (const prop of comp.getAllProperties('exdate')) {
    const tzid = tzidOf(prop);
    for (const value of prop.getValues()) {
      if (!(value instanceof ICAL.Time)) continue;
      shifted.push({ epoch: epochOfTime(value, tzid, displayTz, root), isDate: value.isDate });
    }
  }
  if (shifted.length === 0) return;
  comp.removeAllProperties('exdate');
  for (const exdate of shifted) addMovedExdate(comp, exdate, delta, displayTz);
}

function removeLaterExceptions(root: ICalComponent, targetMs: number, displayTz: string): ICalComponent[] {
  const moved: ICalComponent[] = [];
  for (const ex of exceptionsOf(root)) {
    const rid = epochOfProperty(ex.getFirstProperty('recurrence-id'), displayTz, root);
    if (rid !== null && rid >= targetMs) {
      root.removeSubcomponent(ex);
      moved.push(ex);
    }
  }
  return moved;
}

function copyCalendarShell(root: ICalComponent): ICalComponent {
  const properties = JSON.parse(JSON.stringify(root.jCal[1] ?? [])) as unknown[];
  const shell = new ICAL.Component(['vcalendar', properties, []]);
  for (const vtimezone of root.getAllSubcomponents('vtimezone')) shell.addSubcomponent(cloneComponent(vtimezone));
  return shell;
}

/** Texto de un recurso nuevo. */
export function createIcs(draft: EventDraft, uid: string, now: number): string {
  const root = new ICAL.Component(['vcalendar', baseCalendarProps(), []]);
  const vevent = new ICAL.Component('vevent');
  root.addSubcomponent(vevent);
  vevent.updatePropertyWithValue('uid', normalizeUid(uid));
  setUtcProp(vevent, 'created', now);
  applyDraft(vevent, draft, now, { withRecurrence: true, bumpSequence: false });
  ensureDraftVtimezone(root, draft.timezone, draft.allDay, draft.start);
  return serialize(root);
}

function draftForMove(
  root: ICalComponent,
  master: ICalComponent,
  recurrenceId: string | null,
  displayTz: string,
): EventDraft {
  const masterTzid = tzidOf(master.getFirstProperty('dtstart')) ?? displayTz;
  const recurrence = recurrenceRuleFrom(master, displayTz, root);
  let comp = master;
  let start = 0;
  let end = 0;
  let allDay = false;
  if (recurrenceId === null) {
    const range = rangeOfComponent(master, displayTz, root);
    start = range.start;
    end = range.end;
    allDay = range.allDay;
  } else {
    const found = locateOccurrence(root, master, recurrenceId, masterTzid);
    if (found === null) throw new IcsError(occurrenceErrorMessage(recurrenceId), null);
    comp = found.component;
    start = found.start;
    end = found.end;
    allDay = found.allDay;
  }
  return {
    calendarId: '',
    title: textOf(comp, 'summary'),
    allDay,
    start,
    end,
    timezone: tzidOf(comp.getFirstProperty('dtstart')) ?? displayTz,
    location: textOf(comp, 'location'),
    description: textOf(comp, 'description'),
    status: statusOf(comp),
    alarms: alarmsOf(comp),
    recurrence,
  };
}

/** Aplica draft a la ocurrencia/serie según mode. */
export function applyEdit(
  ics: string,
  recurrenceId: string | null,
  draft: EventDraft,
  mode: EditMode,
  now: number,
  newUid: () => string,
): EditResult {
  const root = rootFromIcs(ics, null);
  const master = masterOf(root);
  if (master === null) throw new IcsError(readErrorMessage(null, t('no contiene VEVENT')), null);
  const event = new ICAL.Event(master);
  const recurring = event.isRecurring();
  // Las horas flotantes se interpretan con la zona del borrador para casar con expandResource.
  const tzFallback = tzidOf(master.getFirstProperty('dtstart')) ?? draft.timezone;

  if (!recurring) {
    if (recurrenceId !== null) throw new IcsError(occurrenceErrorMessage(recurrenceId), null);
    applyDraft(master, draft, now, { withRecurrence: true, bumpSequence: true });
    ensureDraftVtimezone(root, draft.timezone, draft.allDay, draft.start);
    return { ics: serialize(root), newSeries: null };
  }

  if (recurrenceId === null) {
    const oldStart = epochOfProperty(master.getFirstProperty('dtstart'), tzFallback, root);
    applyDraft(master, draft, now, { withRecurrence: true, bumpSequence: true });
    ensureDraftVtimezone(root, draft.timezone, draft.allDay, draft.start);
    if (mode === 'all' && oldStart !== null) {
      const delta = draft.start - oldStart;
      if (delta !== 0) {
        shiftExceptions(root, delta, tzFallback);
        shiftExdates(master, delta, tzFallback, root);
      }
    }
    return { ics: serialize(root), newSeries: null };
  }

  // Valida la ocurrencia antes de bifurcar por modo: un id inexistente lanza.
  const found = locateOccurrence(root, master, recurrenceId, tzFallback);
  if (found === null) throw new IcsError(occurrenceErrorMessage(recurrenceId), null);

  const firstRid = firstRecurrenceId(root, master, tzFallback);
  if (mode === 'all' || (mode === 'following' && recurrenceId === firstRid)) {
    // Se conserva el inicio de la serie: el maestro se desplaza el delta de la ocurrencia editada.
    const delta = draft.start - found.start;
    const masterRange = rangeOfComponent(master, tzFallback, root);
    const seriesDraft: EventDraft = {
      ...draft,
      start: masterRange.start + delta,
      end: masterRange.start + delta + (draft.end - draft.start),
    };
    applyDraft(master, seriesDraft, now, { withRecurrence: true, bumpSequence: true });
    ensureDraftVtimezone(root, seriesDraft.timezone, seriesDraft.allDay, seriesDraft.start);
    if (delta !== 0) {
      shiftExceptions(root, delta, tzFallback);
      shiftExdates(master, delta, tzFallback, root);
    }
    return { ics: serialize(root), newSeries: null };
  }

  if (mode === 'single') {
    const existing = exceptionsOf(root).find(
      (ex) => {
        const ridTime = timeOf(ex.getFirstProperty('recurrence-id'));
        return ridTime !== null && stampOfTime(ridTime, tzidOf(ex.getFirstProperty('recurrence-id')), tzFallback, root) === recurrenceId;
      },
    );
    if (existing !== undefined) {
      applyDraft(existing, draft, now, { withRecurrence: false, bumpSequence: true });
    } else {
      const exception = cloneComponent(master);
      exception.removeAllProperties('rrule');
      exception.removeAllProperties('exdate');
      addStampProp(exception, 'recurrence-id', recurrenceId);
      applyDraft(exception, draft, now, { withRecurrence: false, bumpSequence: false });
      root.addSubcomponent(exception);
    }
    ensureDraftVtimezone(root, draft.timezone, draft.allDay, draft.start);
    return { ics: serialize(root), newSeries: null };
  }

  // mode 'following' sobre una ocurrencia que no es la primera.
  const delta = draft.start - found.start;
  const targetMs = epochOfTime(found.occurrence, tzidOf(master.getFirstProperty('dtstart')), tzFallback, root);
  const baseClone = cloneComponent(master);
  const movedExceptions = removeLaterExceptions(root, targetMs, tzFallback);
  const movedExdates = takeLaterExdates(master, targetMs, tzFallback, root);
  setUntil(master, targetMs, found.occurrence.isDate, tzFallback);
  setUtcProp(master, 'dtstamp', now);
  setUtcProp(master, 'last-modified', now);
  bumpSequence(master);

  const newRoot = copyCalendarShell(root);
  const seriesUid = normalizeUid(newUid());
  baseClone.updatePropertyWithValue('uid', seriesUid);
  baseClone.removeAllProperties('exdate');
  applyDraft(baseClone, draft, now, { withRecurrence: true, bumpSequence: true });
  ensureDraftVtimezone(newRoot, draft.timezone, draft.allDay, draft.start);
  for (const exdate of movedExdates) addMovedExdate(baseClone, exdate, delta, draft.timezone);
  newRoot.addSubcomponent(baseClone);
  for (const exception of movedExceptions) {
    exception.updatePropertyWithValue('uid', seriesUid);
    if (delta !== 0) shiftOneException(exception, root, delta, tzFallback);
    newRoot.addSubcomponent(exception);
  }
  return { ics: serialize(root), newSeries: { uid: seriesUid, ics: serialize(newRoot) } };
}

/** Borrado. Devuelve null si hay que borrar el recurso entero. */
export function applyDelete(
  ics: string,
  recurrenceId: string | null,
  mode: EditMode,
  now: number,
  displayTz: string,
): string | null {
  const root = rootFromIcs(ics, null);
  const master = masterOf(root);
  if (master === null) throw new IcsError(readErrorMessage(null, t('no contiene VEVENT')), null);
  if (recurrenceId === null) return null;
  const tzFallback = tzidOf(master.getFirstProperty('dtstart')) ?? displayTz;
  const event = new ICAL.Event(master);
  const firstRid = firstRecurrenceId(root, master, tzFallback);
  // En 'single', borrar la primera ocurrencia solo añade un EXDATE; el recurso entero cae en 'all'/'following'.
  if (firstRid === recurrenceId && (mode !== 'single' || !event.isRecurring())) return null;
  if (!event.isRecurring()) throw new IcsError(occurrenceErrorMessage(recurrenceId), null);
  const found = locateOccurrence(root, master, recurrenceId, tzFallback);
  if (found === null) throw new IcsError(occurrenceErrorMessage(recurrenceId), null);

  if (mode === 'all') return null;
  if (mode === 'following') {
    const targetMs = epochOfTime(found.occurrence, tzidOf(master.getFirstProperty('dtstart')), tzFallback, root);
    removeLaterExceptions(root, targetMs, tzFallback);
    takeLaterExdates(master, targetMs, tzFallback, root);
    setUntil(master, targetMs, found.occurrence.isDate, tzFallback);
    setUtcProp(master, 'dtstamp', now);
    setUtcProp(master, 'last-modified', now);
    bumpSequence(master);
    return serialize(root);
  }

  // mode 'single'
  const existing = exceptionsOf(root).find((ex) => {
    const ridTime = timeOf(ex.getFirstProperty('recurrence-id'));
    return ridTime !== null && stampOfTime(ridTime, tzidOf(ex.getFirstProperty('recurrence-id')), tzFallback, root) === recurrenceId;
  });
  if (existing !== undefined) root.removeSubcomponent(existing);
  addExdate(master, recurrenceId);
  setUtcProp(master, 'dtstamp', now);
  setUtcProp(master, 'last-modified', now);
  bumpSequence(master);
  return serialize(root);
}

/** Desplaza la ocurrencia a [start,end) manteniendo el resto de campos. */
export function applyMove(
  ics: string,
  recurrenceId: string | null,
  start: number,
  end: number,
  mode: EditMode,
  now: number,
  newUid: () => string,
  displayTz: string,
): EditResult {
  const root = rootFromIcs(ics, null);
  const master = masterOf(root);
  if (master === null) throw new IcsError(readErrorMessage(null, t('no contiene VEVENT')), null);
  const draft = draftForMove(root, master, recurrenceId, displayTz);
  draft.start = start;
  draft.end = end;
  return applyEdit(ics, recurrenceId, draft, mode, now, newUid);
}
