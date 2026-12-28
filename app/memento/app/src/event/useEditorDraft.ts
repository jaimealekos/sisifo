// Estado y borrador derivado de la ficha única de evento
//.
import { useState } from 'react';
import { parseQuick } from '@memento/core';
import type { Alarm, CalendarConfig, EventDraft, RecurrenceRule } from '@memento/core';
import type { DateRange } from '../datepicker/index.ts';
import { t } from '../i18n/index.ts';
import { repeatErrorOf } from './repeatRule.ts';

export interface EditorDraftState {
  title: string;
  setTitle(value: string): void;
  effectiveTitle: string;
  natural: boolean;
  range: DateRange;
  chooseRange(next: DateRange): void;
  calendarId: string;
  setCalendarId(value: string): void;
  location: string;
  setLocation(value: string): void;
  description: string;
  setDescription(value: string): void;
  alarms: Alarm[];
  setAlarms(value: Alarm[]): void;
  recurrence: RecurrenceRule | null;
  setRecurrence(value: RecurrenceRule | null): void;
  draft: EventDraft;
  dirty: boolean;
  titleError: string | null;
  rangeError: string | null;
  repeatError: string | null;
  error: string | null;
}

function sameDraft(a: EventDraft, b: EventDraft): boolean {
  return (
    a.calendarId === b.calendarId &&
    a.title === b.title &&
    a.allDay === b.allDay &&
    a.start === b.start &&
    a.end === b.end &&
    a.timezone === b.timezone &&
    a.location === b.location &&
    a.description === b.description &&
    a.status === b.status &&
    JSON.stringify(a.alarms) === JSON.stringify(b.alarms) &&
    JSON.stringify(a.recurrence) === JSON.stringify(b.recurrence)
  );
}

/** Capitaliza la primera letra del título entendido («cena con Ana» → «Cena con Ana»). */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Un texto de solo espacios se guarda vacío. */
function blankToEmpty(text: string): string {
  return text.trim() === '' ? '' : text;
}

function rangeErrorOf(range: DateRange): string | null {
  if (range.end < range.start) {
    return range.allDay
      ? t('La fecha de fin es anterior a la de inicio. Cambia una de las dos.')
      : t('La hora de fin es anterior a la de inicio. Cambia una de las dos.');
  }
  if (range.allDay && range.end === range.start) return t('El evento debe durar al menos un día.');
  return null;
}

export function useEditorDraft(p: {
  initial: EventDraft;
  isNew: boolean;
  calendars: CalendarConfig[];
  tz: string;
  now: number;
}): EditorDraftState {
  const [title, setTitle] = useState(p.initial.title);
  const [range, setRange] = useState<DateRange>({ start: p.initial.start, end: p.initial.end, allDay: p.initial.allDay });
  const [calendarId, setCalendarIdValue] = useState(p.initial.calendarId);
  const [calendarTouched, setCalendarTouched] = useState(false);
  const [location, setLocationValue] = useState(p.initial.location);
  const [locationTouched, setLocationTouched] = useState(false);
  const [description, setDescription] = useState(p.initial.description);
  const [alarms, setAlarms] = useState<Alarm[]>(p.initial.alarms);
  const [recurrence, setRecurrenceValue] = useState<RecurrenceRule | null>(p.initial.recurrence);
  const [repeatTouched, setRepeatTouched] = useState(false);
  const [manual, setManual] = useState<DateRange | null>(null);
  const [manualSignature, setManualSignature] = useState<string | null>(null);

  // El lenguaje natural solo actúa al crear desde el vacío, nunca al editar ni al duplicar (§5).
  const natural = p.isNew && p.initial.title === '';
  const quick = natural
    ? parseQuick(title, p.now, p.tz, p.calendars.map((calendar) => ({ id: calendar.id, name: calendar.name })))
    : null;
  const recognized =
    quick !== null &&
    quick.spans.some((span) => span.kind === 'date' || span.kind === 'time' || span.kind === 'duration' || span.kind === 'recurrence');
  // «Firma» del título: el texto de sus fragmentos de fecha, hora y duración (§8.4).
  const signature =
    quick === null
      ? ''
      : quick.spans
          .filter((span) => span.kind === 'date' || span.kind === 'time' || span.kind === 'duration')
          .map((span) => title.slice(span.from, span.to))
          .join('|');
  const useManual = manual !== null && manualSignature === signature;
  const shownRange: DateRange =
    natural && quick !== null
      ? useManual
        ? (manual as DateRange)
        : {
            start: recognized ? quick.start : range.start,
            end: recognized ? quick.end : range.end,
            allDay: recognized ? quick.allDay : range.allDay,
          }
      : range;

  const parsedTitle = quick !== null ? quick.title : '';
  const effectiveTitle = natural ? capitalize(parsedTitle.trim() !== '' ? parsedTitle : title) : title;
  const shownLocation = natural && quick !== null && !locationTouched ? (quick.location ?? '') : location;
  const shownRecurrence = natural && quick !== null && !repeatTouched ? quick.recurrence : recurrence;
  const shownCalendarId = natural && quick !== null && quick.calendarId !== null && !calendarTouched ? quick.calendarId : calendarId;

  const titleError = effectiveTitle.trim() === '' ? t('Escribe un título para el evento.') : null;
  const rangeError = rangeErrorOf(shownRange);
  const repeatError = repeatErrorOf(shownRecurrence, shownRange.start, p.tz);
  const error = titleError ?? rangeError ?? repeatError;

  const draft: EventDraft = {
    calendarId: shownCalendarId,
    title: effectiveTitle.trim(),
    allDay: shownRange.allDay,
    start: shownRange.start,
    end: shownRange.end,
    timezone: p.initial.timezone,
    location: blankToEmpty(shownLocation),
    description: blankToEmpty(description),
    status: p.initial.status,
    alarms,
    recurrence: shownRecurrence,
  };

  const setLocation = (value: string) => {
    setLocationTouched(true);
    setLocationValue(value);
  };
  const setCalendarId = (value: string) => {
    setCalendarTouched(true);
    setCalendarIdValue(value);
  };
  const setRecurrence = (value: RecurrenceRule | null) => {
    setRepeatTouched(true);
    setRecurrenceValue(value);
  };
  const chooseRange = (next: DateRange) => {
    setManual(next);
    setManualSignature(signature);
    setRange(next);
  };

  return {
    title,
    setTitle,
    effectiveTitle,
    natural,
    range: shownRange,
    chooseRange,
    calendarId: shownCalendarId,
    setCalendarId,
    location: shownLocation,
    setLocation,
    description,
    setDescription,
    alarms,
    setAlarms,
    recurrence: shownRecurrence,
    setRecurrence,
    draft,
    dirty: !sameDraft(draft, p.initial),
    titleError,
    rangeError,
    repeatError,
    error,
  };
}
