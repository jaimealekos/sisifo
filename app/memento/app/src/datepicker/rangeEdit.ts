// Cálculo puro del selector de fecha y hora. Sin DOM: todas las funciones reciben la zona.
import { addDays, dayKey, startOfDay, zonedParts, zonedToUtc } from '@memento/core';
import { msg, t } from '../i18n/index.ts';
import { weekdayShort } from '../layout/index.ts';

/** Intervalo de un evento en ms UTC. Con `allDay`, `end` es 0:00 del día siguiente al último. */
export interface DateRange {
  start: number;
  end: number;
  allDay: boolean;
}

export type PickerSide = 'start' | 'end';

const DAY_MS = 86_400_000;
const STEP_MS = 15 * 60_000;

const MONTHS_SHORT = [
  msg('ene'), msg('feb'), msg('mar'), msg('abr'), msg('may'), msg('jun'),
  msg('jul'), msg('ago'), msg('sept'), msg('oct'), msg('nov'), msg('dic'),
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** «9:05». */
function clockLabel(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.hour}:${pad2(p.minute)}`;
}

/** Número de días naturales entre dos instantes locales (positivo si `to` es posterior). */
function calendarDaysBetween(from: number, to: number, tz: string): number {
  let count = 0;
  let cursor = startOfDay(from, tz);
  const target = startOfDay(to, tz);
  while (cursor < target) {
    cursor = addDays(cursor, 1, tz);
    count++;
  }
  while (cursor > target) {
    cursor = addDays(cursor, -1, tz);
    count--;
  }
  return count;
}

/** Días que abarca el rango todo el día (end exclusivo). */
function daySpan(range: DateRange, tz: string): number {
  let count = 0;
  let cursor = startOfDay(range.start, tz);
  let guard = 0;
  while (cursor < range.end && guard < 4000) {
    cursor = addDays(cursor, 1, tz);
    count++;
    guard++;
  }
  return count;
}

/** Mueve el inicio conservando la duración (ms o días, según `allDay`). */
export function moveStart(range: DateRange, nextStart: number, tz: string): DateRange {
  if (range.allDay) {
    const span = daySpan(range, tz);
    const start = startOfDay(nextStart, tz);
    return { ...range, start, end: addDays(start, span, tz) };
  }
  const duration = range.end - range.start;
  return { ...range, start: nextStart, end: nextStart + duration };
}

/** Fija el fin; si queda antes del inicio, avanza días hasta dejarlo después. */
export function setEnd(range: DateRange, nextEnd: number, tz: string): { range: DateRange; rolledToNextDay: boolean } {
  let end = nextEnd;
  let guard = 0;
  while (end < range.start && guard < 4000) {
    end = addDays(end, 1, tz);
    guard++;
  }
  return {
    range: { ...range, end },
    rolledToNextDay: dayKey(end, tz) !== dayKey(range.start, tz),
  };
}

/** Fija el día de un extremo conservando su hora local (el inicio arrastra el fin). */
export function setDay(range: DateRange, side: PickerSide, day: number, tz: string): DateRange {
  const target = startOfDay(day, tz);
  if (range.allDay) {
    if (side === 'start') return moveStart(range, target, tz);
    return { ...range, end: addDays(target, 1, tz) };
  }
  const source = side === 'start' ? range.start : range.end;
  const sourceParts = zonedParts(source, tz);
  const dayParts = zonedParts(target, tz);
  const moved = zonedToUtc(
    { year: dayParts.year, month: dayParts.month, day: dayParts.day, hour: sourceParts.hour, minute: sourceParts.minute, second: sourceParts.second },
    tz,
  );
  if (side === 'start') return moveStart(range, moved, tz);
  return setEnd(range, moved, tz).range;
}

/** Etiqueta de la hora pedida si el resultado no la pudo respetar (hueco de cambio de hora). */
function normalizedLabel(result: number, hour: number, minute: number, tz: string): string | null {
  const p = zonedParts(result, tz);
  return p.hour === hour && p.minute === minute ? null : `${hour}:${pad2(minute)}`;
}

/** Cambia la hora de un extremo. En «Fin», una hora anterior al inicio pasa al día siguiente. */
export function setTime(
  range: DateRange,
  side: PickerSide,
  hour: number,
  minute: number,
  tz: string,
): { range: DateRange; rolledToNextDay: boolean; normalizedFrom: string | null } {
  if (side === 'start') {
    const p = zonedParts(range.start, tz);
    const nextStart = zonedToUtc({ year: p.year, month: p.month, day: p.day, hour, minute }, tz);
    const normalizedFrom = normalizedLabel(nextStart, hour, minute, tz);
    return { range: moveStart(range, nextStart, tz), rolledToNextDay: false, normalizedFrom };
  }
  const startKey = dayKey(range.start, tz);
  const sameDay = dayKey(range.end, tz) === startKey;
  const base = zonedParts(sameDay ? range.start : range.end, tz);
  let candidate = zonedToUtc({ year: base.year, month: base.month, day: base.day, hour, minute }, tz);
  if (candidate < range.start) candidate = addDays(candidate, 1, tz);
  const normalizedFrom = normalizedLabel(candidate, hour, minute, tz);
  return {
    range: { ...range, end: candidate },
    rolledToNextDay: dayKey(candidate, tz) !== startKey,
    normalizedFrom,
  };
}

/** Mensaje del error de rango (fin antes del inicio), según sea todo el día o con hora. */
export function rangeErrorMessage(range: DateRange): string | null {
  if (range.end >= range.start) return null;
  return range.allDay
    ? t('La fecha de fin es anterior a la de inicio. Cambia una de las dos.')
    : t('La hora de fin es anterior a la de inicio. Cambia una de las dos.');
}

/** Enciende o apaga «Todo el día» recordando las horas previas si las hay. */
export function toggleAllDay(range: DateRange, on: boolean, remembered: DateRange | null, tz: string): DateRange {
  if (!on) {
    if (remembered !== null) return { ...remembered, allDay: false };
    const startParts = zonedParts(range.start, tz);
    const lastMs = Math.max(range.start, range.end - 1);
    const lastParts = zonedParts(lastMs, tz);
    const start = zonedToUtc({ year: startParts.year, month: startParts.month, day: startParts.day, hour: 9, minute: 0 }, tz);
    let end = zonedToUtc({ year: lastParts.year, month: lastParts.month, day: lastParts.day, hour: 10, minute: 0 }, tz);
    if (end <= start) end = addDays(end, 1, tz);
    return { start, end, allDay: false };
  }
  const start = startOfDay(range.start, tz);
  const lastMs = Math.max(range.start, range.end - 1);
  const end = addDays(startOfDay(lastMs, tz), 1, tz);
  return { start, end, allDay: true };
}

/** Mueve el evento entero a hoy, mañana o una semana después sin mover la hora local. */
export function shiftPreset(range: DateRange, preset: 'today' | 'tomorrow' | 'week', now: number, tz: string): DateRange {
  const delta =
    preset === 'week' ? 7 : calendarDaysBetween(range.start, now, tz) + (preset === 'tomorrow' ? 1 : 0);
  return { ...range, start: addDays(range.start, delta, tz), end: addDays(range.end, delta, tz) };
}

/** Etiqueta legible de una duración: «0 min», «45 min», «1 h», «1 h 15 min». */
export function durationLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 60_000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${minutes} min`;
}

/** Franjas de 15 min de un día local, sumando en UTC para respetar los cambios de hora. */
function dayOptions(day: number, tz: string): Array<{ at: number; label: string }> {
  const dayEnd = addDays(day, 1, tz);
  const options: Array<{ at: number; label: string }> = [];
  const seen = new Map<string, number>();
  for (let at = day; at < dayEnd; at += STEP_MS) {
    const label = clockLabel(at, tz);
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    options.push({ at, label: count > 1 ? t('{time} ({count}.ª)', { time: label, count }) : label });
  }
  return options;
}

/** Horas ofrecidas por la lista para un extremo, con duración en «Fin» si dura menos de 24 h. */
export function timeOptions(
  range: DateRange,
  side: PickerSide,
  tz: string,
): Array<{ at: number; label: string; duration: string | null }> {
  if (side === 'start') {
    return dayOptions(startOfDay(range.start, tz), tz).map((option) => ({ ...option, duration: null }));
  }
  const sameDay = dayKey(range.end, tz) === dayKey(range.start, tz);
  let options = dayOptions(startOfDay(range.end, tz), tz);
  if (sameDay) options = options.filter((option) => option.at >= range.start);
  if (!options.some((option) => option.at === range.end)) {
    options = [...options, { at: range.end, label: clockLabel(range.end, tz) }].sort((a, b) => a.at - b.at);
  }
  const showDuration = range.end - range.start < DAY_MS;
  return options.map((option) => ({
    at: option.at,
    label: option.label,
    duration: showDuration ? durationLabel(Math.max(0, option.at - range.start)) : null,
  }));
}

/** Interpreta una hora escrita a mano: «9», «930», «9:30», «9.30», «9h30», «21h». */
export function parseTypedTime(text: string): { hour: number; minute: number } | null {
  const t = text.trim().toLowerCase();
  let hour: number;
  let minute: number;
  let match = /^(\d{1,2})[:.](\d{1,2})$/.exec(t);
  if (match !== null) {
    hour = Number(match[1]);
    minute = Number(match[2]);
  } else {
    match = /^(\d{1,2})h(\d{1,2})?$/.exec(t);
    if (match !== null) {
      hour = Number(match[1]);
      minute = match[2] === undefined ? 0 : Number(match[2]);
    } else if (/^\d{3}$/.test(t)) {
      hour = Number(t.slice(0, 1));
      minute = Number(t.slice(1));
    } else if (/^\d{4}$/.test(t)) {
      hour = Number(t.slice(0, 2));
      minute = Number(t.slice(2));
    } else if (/^\d{1,2}$/.test(t)) {
      hour = Number(t);
      minute = 0;
    } else {
      return null;
    }
  }
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/** Texto del disparador. */
export function rangeLabel(range: DateRange, tz: string, now: number): string {
  const startParts = zonedParts(range.start, tz);
  const endParts = zonedParts(range.end, tz);
  const lastMs = Math.max(range.start, range.end - 1);
  const lastParts = zonedParts(lastMs, tz);
  const nowYear = zonedParts(now, tz).year;
  const startWeekday = weekdayShort(startParts.weekday - 1);
  const endWeekday = weekdayShort(lastParts.weekday - 1);
  const startMonth = t(MONTHS_SHORT[startParts.month - 1] ?? '');
  const endMonth = t(MONTHS_SHORT[lastParts.month - 1] ?? '');
  const startDate = `${startWeekday} ${startParts.day} ${startMonth}`;
  const endDate = `${endWeekday} ${lastParts.day} ${endMonth}`;
  const startYear = startParts.year !== nowYear ? ` ${startParts.year}` : '';
  const sameDay = startParts.year === lastParts.year && startParts.month === lastParts.month && startParts.day === lastParts.day;

  if (range.allDay) {
    if (sameDay) return t('Todo el día · {date}', { date: `${startDate}${startYear}` });
    if (startParts.year === lastParts.year && startParts.month === lastParts.month) {
      return t('{start} – {end}{year} · todo el día', {
        start: `${startWeekday} ${startParts.day}`,
        end: endDate,
        year: startYear,
      });
    }
    const endYear = lastParts.year !== nowYear ? ` ${lastParts.year}` : '';
    return t('{start} – {end} · todo el día', {
      start: `${startDate}${startYear}`,
      end: `${endDate}${endYear}`,
    });
  }

  const startTime = `${startParts.hour}:${pad2(startParts.minute)}`;
  const endTime = `${endParts.hour}:${pad2(endParts.minute)}`;
  if (sameDay) return `${startDate}${startYear} · ${startTime}–${endTime}`;
  return `${startDate}${startYear} ${startTime} – ${endDate} ${endTime}`;
}
