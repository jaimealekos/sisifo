// Textos de fecha según idioma (24 h).
import { addDays, dayKey, startOfDay, startOfWeek, zonedParts } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { msg, t } from '../i18n/index.ts';

const MONTHS = [
  msg('enero'), msg('febrero'), msg('marzo'), msg('abril'), msg('mayo'), msg('junio'),
  msg('julio'), msg('agosto'), msg('septiembre'), msg('octubre'), msg('noviembre'), msg('diciembre'),
];
const MONTHS_SHORT = [
  msg('ene'), msg('feb'), msg('mar'), msg('abr'), msg('may'), msg('jun'),
  msg('jul'), msg('ago'), msg('sept'), msg('oct'), msg('nov'), msg('dic'),
];
// Índice 0 = domingo … 6 = sábado para `dayTitle` (`zonedParts` da weekday 1 = lunes … 7 = domingo).
const WEEKDAYS = [
  msg('domingo'), msg('lunes'), msg('martes'), msg('miércoles'), msg('jueves'), msg('viernes'), msg('sábado'),
];


function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** «Octubre 2026» */
export function monthTitle(anchor: number, tz: string): string {
  const p = zonedParts(anchor, tz);
  const month = t(MONTHS[p.month - 1] ?? '');
  return t('{month} {year}', { month: capitalize(month), year: p.year });
}

/** «12 – 18 oct 2026» / «28 sept – 4 oct 2026» / «28 dic 2026 – 3 ene 2027» */
export function weekTitle(anchor: number, tz: string): string {
  const start = startOfWeek(anchor, tz);
  const end = addDays(start, 6, tz);
  const s = zonedParts(start, tz);
  const e = zonedParts(end, tz);
  const sm = t(MONTHS_SHORT[s.month - 1] ?? '');
  const em = t(MONTHS_SHORT[e.month - 1] ?? '');
  if (s.year === e.year && s.month === e.month) {
    return `${s.day} – ${e.day} ${em} ${s.year}`;
  }
  if (s.year === e.year) return `${s.day} ${sm} – ${e.day} ${em} ${s.year}`;
  return `${s.day} ${sm} ${s.year} – ${e.day} ${em} ${e.year}`;
}

/** «Miércoles, 14 de octubre de 2026» */
export function dayTitle(anchor: number, tz: string): string {
  const p = zonedParts(anchor, tz);
  const weekday = capitalize(t(WEEKDAYS[p.weekday % 7] ?? ''));
  const month = t(MONTHS[p.month - 1] ?? '');
  return t('{weekday}, {day} de {month} de {year}', { weekday, day: p.day, month, year: p.year });
}

/** 0..6 → «lun» … «dom» */
export function weekdayShort(i: number): string {
  if (i < 0 || i > 6) return '';
  return t(WEEKDAYS[(i + 1) % 7] ?? '').slice(0, 3);
}

/** «9:05», «21:30» */
export function timeLabel(t: number, tz: string): string {
  const p = zonedParts(t, tz);
  return `${p.hour}:${pad2(p.minute)}`;
}

/** «Todo el día», «9:00 – 10:30», «14 oct 21:00 – 15 oct 2:00», «10 – 12 oct» */
export function rangeLabel(o: Occurrence, tz: string): string {
  if (o.allDay) {
    const start = startOfDay(o.start, tz);
    const lastMs = o.end - 1;
    const end = startOfDay(lastMs < o.start ? o.start : lastMs, tz);
    const s = zonedParts(start, tz);
    const e = zonedParts(end, tz);
    if (s.year === e.year && s.month === e.month && s.day === e.day) return t('Todo el día');
    const sm = t(MONTHS_SHORT[s.month - 1] ?? '');
    const em = t(MONTHS_SHORT[e.month - 1] ?? '');
    if (s.year === e.year && s.month === e.month) return `${s.day} – ${e.day} ${em}`;
    if (s.year === e.year) return `${s.day} ${sm} – ${e.day} ${em}`;
    return `${s.day} ${sm} ${s.year} – ${e.day} ${em} ${e.year}`;
  }

  const s = zonedParts(o.start, tz);
  const e = zonedParts(o.end, tz);
  const startTime = `${s.hour}:${pad2(s.minute)}`;
  const endTime = `${e.hour}:${pad2(e.minute)}`;
  const lastMs = Math.max(o.start, o.end - 1);
  if (dayKey(o.start, tz) === dayKey(lastMs, tz)) return `${startTime} – ${endTime}`;
  const sm = t(MONTHS_SHORT[s.month - 1] ?? '');
  const em = t(MONTHS_SHORT[e.month - 1] ?? '');
  return `${s.day} ${sm} ${startTime} – ${e.day} ${em} ${endTime}`;
}

/** «Hoy», «Mañana», «Ayer» o «jue 15 oct» */
export function relativeDayLabel(day: number, now: number, tz: string): string {
  const key = dayKey(day, tz);
  if (key === dayKey(now, tz)) return t('Hoy');
  if (key === dayKey(addDays(now, 1, tz), tz)) return t('Mañana');
  if (key === dayKey(addDays(now, -1, tz), tz)) return t('Ayer');
  const p = zonedParts(day, tz);
  return `${weekdayShort(p.weekday - 1)} ${p.day} ${t(MONTHS_SHORT[p.month - 1] ?? '')}`;
}
