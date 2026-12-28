// Cálculo puro de la repetición personalizada de la ficha de evento
//. Sin DOM.
import { zonedParts, zonedToUtc } from '@memento/core';
import type { RecurrenceRule, Weekday } from '@memento/core';
import { msg, t } from '../i18n/index.ts';

export type RepeatKind = 'none' | 'daily' | 'weekly' | 'monthlyDay' | 'monthlyPos' | 'yearly' | 'weekdays' | 'custom';
export type RepeatUnit = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type EndMode = 'never' | 'until' | 'count';

export const MAX_INTERVAL = 99;
export const MAX_COUNT = 999;
export const REPEAT_UNTIL_TIME = '23:59';
export const DEFAULT_INTERVAL = 2;
export const DEFAULT_COUNT = 10;

const MONTHS = [
  msg('enero'), msg('febrero'), msg('marzo'), msg('abril'), msg('mayo'), msg('junio'),
  msg('julio'), msg('agosto'), msg('septiembre'), msg('octubre'), msg('noviembre'), msg('diciembre'),
];
const MONTHS_SHORT = [
  msg('ene'), msg('feb'), msg('mar'), msg('abr'), msg('may'), msg('jun'),
  msg('jul'), msg('ago'), msg('sept'), msg('oct'), msg('nov'), msg('dic'),
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** «2026-12-31» */
export function dateValue(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** «9 de octubre de 2026» */
function longDate(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return t('{day} de {month} de {year}', {
    day: p.day,
    month: t(MONTHS[p.month - 1] ?? ''),
    year: p.year,
  });
}

function monthNumber(word: string): number {
  const w = word.toLowerCase();
  if (w === 'sep') return 9;
  const full = MONTHS.indexOf(w);
  if (full >= 0) return full + 1;
  const short = MONTHS_SHORT.indexOf(w);
  return short >= 0 ? short + 1 : 0;
}

/** Entiende «2026-10-09» y «vie 9 oct 2026»; null si no se entiende. */
function parseDate(text: string, tz: string): number | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso !== null) {
    return zonedToUtc({ year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) }, tz);
  }
  const m = /^(?:[^\s]+\s+)?(\d{1,2})\s+(?:de\s+)?([a-záéíóúñ]+)\s+(?:de\s+)?(\d{4})$/i.exec(t);
  if (m === null) return null;
  const month = monthNumber(m[2] ?? '');
  if (month === 0) return null;
  return zonedToUtc({ year: Number(m[3]), month, day: Number(m[1]) }, tz);
}

/** Combina fecha y hora escritas a mano; «9:40» es válido. Devuelve null si no se entiende. */
export function combine(date: string, time: string, tz: string): number | null {
  const day = parseDate(date, tz);
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (day === null || tm === null) return null;
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  if (hour > 23 || minute > 59) return null;
  const p = zonedParts(day, tz);
  return zonedToUtc({ year: p.year, month: p.month, day: p.day, hour, minute }, tz);
}

export function makeRule(
  freq: RepeatUnit,
  interval: number,
  byDay: Weekday[],
  byMonthDay: number | null,
  bySetPos: RecurrenceRule['bySetPos'],
): RecurrenceRule {
  return { freq, interval, byDay, byMonthDay, bySetPos, until: null, count: null, raw: null };
}

export function kindOf(rule: RecurrenceRule | null): RepeatKind {
  if (rule === null) return 'none';
  if (rule.raw !== null || rule.until !== null || rule.count !== null || rule.interval !== 1) return 'custom';
  if (rule.freq === 'DAILY') return 'daily';
  if (rule.freq === 'YEARLY') return 'yearly';
  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay.join(',');
    if (days === 'MO,TU,WE,TH,FR') return 'weekdays';
    if (rule.byDay.length > 1) return 'custom';
    return 'weekly';
  }
  return rule.bySetPos !== null ? 'monthlyPos' : 'monthlyDay';
}

/** Campos del panel «Personalizada»; el texto se conserva tal cual lo escribe la persona. */
export interface RepeatFields {
  unit: RepeatUnit;
  interval: string;
  days: Weekday[];
  endMode: EndMode;
  until: string;
  count: string;
}

/** Campos del panel que corresponden a una regla; `defaultDay` es el día si la regla no trae ninguno. */
export function fieldsOf(rule: RecurrenceRule | null, tz: string, defaultDay: Weekday): RepeatFields {
  return {
    unit: rule?.freq ?? 'WEEKLY',
    interval: String(rule?.interval ?? DEFAULT_INTERVAL),
    days: rule?.byDay.length ? rule.byDay : [defaultDay],
    endMode: rule?.count != null ? 'count' : rule?.until != null ? 'until' : 'never',
    until: rule?.until != null ? dateValue(rule.until, tz) : '',
    count: String(rule?.count ?? DEFAULT_COUNT),
  };
}

/**
 * Regla de los campos del panel. Un valor mal escrito queda como NaN para que
 * `repeatErrorOf` lo señale en vez de guardar una regla sin fin.
 */
export function buildRule(fields: RepeatFields, monthDay: number, tz: string): RecurrenceRule {
  const until = fields.endMode === 'until' ? (combine(fields.until, REPEAT_UNTIL_TIME, tz) ?? Number.NaN) : null;
  return {
    freq: fields.unit,
    interval: Number(fields.interval),
    byDay: fields.unit === 'WEEKLY' ? fields.days : [],
    byMonthDay: fields.unit === 'MONTHLY' ? monthDay : null,
    bySetPos: null,
    until,
    count: fields.endMode === 'count' ? Number(fields.count) : null,
    raw: null,
  };
}

export function ordinal(day: number): number {
  return Math.floor((day - 1) / 7) + 1;
}

/** Mensaje del error de la regla de repetición; null si es válida. */
export function repeatErrorOf(rule: RecurrenceRule | null, start: number, tz: string): string | null {
  if (rule === null) return null;
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > MAX_INTERVAL) {
    return t('Escribe un número entre 1 y {max}.', { max: MAX_INTERVAL });
  }
  if (rule.count !== null && (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > MAX_COUNT)) {
    return t('Escribe un número de veces entre 1 y {max}.', { max: MAX_COUNT });
  }
  if (rule.until !== null && Number.isNaN(rule.until)) return t('Escribe la fecha como 2026-12-31.');
  if (rule.until !== null && rule.until < start) {
    return t('La repetición termina antes de que empiece el evento. Elige una fecha posterior al {date}.', {
      date: longDate(start, tz),
    });
  }
  return null;
}
