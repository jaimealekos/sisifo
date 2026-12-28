// Interpreta una frase corta, en el idioma de la aplicación, como borrador parcial de evento.
// Cada idioma reconoce solo su vocabulario: mezclarlos convertiría títulos en fechas («cena Sun»).
// Sin dependencias de Node: lo importa también el renderer.
// Nunca lanza: lo que no se reconoce queda en `title`.

import type { RecurrenceRule, Weekday } from './model.ts';
import { language } from './i18n/index.ts';
import { addDays, startOfDay, startOfWeek, zonedParts, zonedToUtc } from './time.ts';

export interface QuickCalendar { id: string; name: string }

export interface QuickResult {
  title: string;
  allDay: boolean;
  start: number;
  end: number;
  recurrence: RecurrenceRule | null;
  calendarId: string | null;
  location: string | null;
  spans: Array<{ from: number; to: number; kind: 'date' | 'time' | 'duration' | 'recurrence' | 'calendar' | 'location' }>;
}

type SpanKind = QuickResult['spans'][number]['kind'];
type PeriodKind = 'manana' | 'tarde' | 'noche';

interface Token { fold: string; start: number; end: number }
interface DateParts { year: number; month: number; day: number }
interface Clock { hour: number; minute: number; ampm: boolean; fixed: boolean }
interface TimeValue { hour: number; minute: number; daypart: PeriodKind | null; infer: boolean }
interface RangeResult {
  count: number;
  start: { hour: number; minute: number };
  end: { hour: number; minute: number };
  daypart: PeriodKind | null;
}

interface Ctx {
  text: string;
  tokens: Token[];
  n: number;
  calendars: QuickCalendar[];
  now: number;
  tz: string;
  p: ReturnType<typeof zonedParts>;
  today: DateParts;
}

const WEEKDAYS_ES: Record<string, number> = {
  lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7,
  lun: 1, mar: 2, mie: 3, jue: 4, vie: 5, sab: 6, dom: 7,
};
const WEEKDAYS_EN: Record<string, number> = {
  monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7,
  mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6, sun: 7,
};
const WEEKDAY_LABELS: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

const MONTHS_ES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7,
  agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12,
};
const MONTHS_EN: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const CONNECTORS_ES = new Set(['el', 'a', 'las', 'de', 'en', 'para']);
const CONNECTORS_EN = new Set(['the', 'at', 'on', 'of', 'in', 'for']);

function isConnector(token: string | undefined): boolean {
  if (token === undefined) return false;
  return (language() === 'en' ? CONNECTORS_EN : CONNECTORS_ES).has(token);
}

const DAY_PERIODS_ES: Record<string, { hour: number; minute: number }> = {
  manana: { hour: 9, minute: 0 },
  tarde: { hour: 17, minute: 0 },
  noche: { hour: 21, minute: 0 },
  mediodia: { hour: 12, minute: 0 },
};
const DAY_PERIODS_EN: Record<string, { hour: number; minute: number }> = {
  morning: { hour: 9, minute: 0 },
  afternoon: { hour: 17, minute: 0 },
  evening: { hour: 20, minute: 0 },
  night: { hour: 21, minute: 0 },
  noon: { hour: 12, minute: 0 },
  midnight: { hour: 0, minute: 0 },
};

// --- Normalización y utilidades base ----------------------------------------

/** Normaliza un carácter a una sola unidad ASCII en minúscula, conservando la longitud. */
function foldChar(ch: string): string {
  const decomposed = ch.normalize('NFD');
  return (decomposed[0] ?? ch).toLowerCase();
}

function foldText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) out += foldChar(text[i] ?? '');
  return out;
}

function tokenize(text: string): Token[] {
  const fold = foldText(text);
  const tokens: Token[] = [];
  const re = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(fold)) !== null) {
    tokens.push({ fold: match[0], start: match.index, end: match.index + match[0].length });
  }
  return tokens;
}

function tok(ctx: Ctx, i: number): string | undefined {
  return ctx.tokens[i]?.fold;
}

function weekdayOf(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const names = language() === 'en' ? WEEKDAYS_EN : WEEKDAYS_ES;
  return names[value.replace(/[.,]$/, '')];
}

function monthOf(value: string | undefined): number | undefined {
  return (language() === 'en' ? MONTHS_EN : MONTHS_ES)[value ?? ''];
}

/** Preposición entre el día y el mes: «3 de mayo», «3 of May». */
function isOf(value: string | undefined): boolean {
  return value === (language() === 'en' ? 'of' : 'de');
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

function normalizeYear(year: number): number {
  return year < 100 ? 2000 + year : year;
}

function partsOf(ctx: Ctx, t: number): DateParts {
  const q = zonedParts(t, ctx.tz);
  return { year: q.year, month: q.month, day: q.day };
}

function before(a: DateParts, b: DateParts): boolean {
  if (a.year !== b.year) return a.year < b.year;
  if (a.month !== b.month) return a.month < b.month;
  return a.day < b.day;
}

function nextMonth(d: DateParts): DateParts {
  let month = d.month + 1;
  let year = d.year;
  if (month > 12) { month = 1; year++; }
  return { year, month, day: Math.min(d.day, daysInMonth(year, month)) };
}

// --- Fechas -----------------------------------------------------------------

function makeDate(ctx: Ctx, month: number, day: number, year: number | undefined): DateParts | null {
  if (month < 1 || month > 12 || day < 1) return null;
  const resolved = year ?? (month < ctx.p.month || (month === ctx.p.month && day < ctx.p.day) ? ctx.p.year + 1 : ctx.p.year);
  return day <= daysInMonth(resolved, month) ? { year: resolved, month, day } : null;
}

function resolveDayOfMonth(ctx: Ctx, day: number): DateParts | null {
  if (day < 1 || day > 31) return null;
  let year = ctx.p.year;
  let month = ctx.p.month;
  if (day < ctx.p.day) month++;
  while (day > daysInMonth(year, month)) {
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return { year, month, day };
}

function relativeDayAt(ctx: Ctx, i: number): { count: number; offset: number } | null {
  const f = tok(ctx, i);
  if (language() === 'en') {
    if (f === 'today') return { count: 1, offset: 0 };
    if (f === 'tomorrow') return { count: 1, offset: 1 };
    if (f === 'day' && tok(ctx, i + 1) === 'after' && tok(ctx, i + 2) === 'tomorrow') {
      return { count: 3, offset: 2 };
    }
    if (f === 'in') {
      const n = tok(ctx, i + 1);
      if (n !== undefined && /^\d{1,3}$/.test(n) && (tok(ctx, i + 2) === 'day' || tok(ctx, i + 2) === 'days')) {
        return { count: 3, offset: Number(n) };
      }
    }
    return null;
  }
  if (f === 'hoy') return { count: 1, offset: 0 };
  if (f === 'manana') return { count: 1, offset: 1 };
  if (f === 'pasado' && tok(ctx, i + 1) === 'manana') return { count: 2, offset: 2 };
  return null;
}

function weekdayAt(ctx: Ctx, i: number): { count: number; date: DateParts } | null {
  let j = i;
  let forced = false;
  if (language() === 'en') {
    if (tok(ctx, j) === 'the' || tok(ctx, j) === 'this') j++;
    if (tok(ctx, j) === 'next') { forced = true; j++; }
  } else {
    if (tok(ctx, j) === 'el') j++;
    if (tok(ctx, j) === 'proximo') { forced = true; j++; }
    else if (tok(ctx, j) === 'este') j++;
    else if (tok(ctx, j) === 'que' && tok(ctx, j + 1) === 'viene') { forced = true; j += 2; }
  }
  const wd = weekdayOf(tok(ctx, j));
  if (wd === undefined) return null;
  j++;
  if (language() === 'en') {
    if (tok(ctx, j) === 'next' || tok(ctx, j) === 'coming') { forced = true; j++; }
  } else {
    if (tok(ctx, j) === 'que' && tok(ctx, j + 1) === 'viene') { forced = true; j += 2; }
    else if (tok(ctx, j) === 'proximo') { forced = true; j++; }
  }
  const base = forced
    ? addDays(startOfWeek(ctx.now, ctx.tz), 7 + (wd - 1), ctx.tz)
    : addDays(startOfDay(ctx.now, ctx.tz), (wd - ctx.p.weekday + 7) % 7, ctx.tz);
  // Un rango de fechas tras el día de la semana se interpreta por su cuenta.
  if (dateRangeAt(ctx, j) !== null) return null;
  if (language() === 'en' && rangeAt(ctx, j) !== null) {
    return { count: j - i, date: partsOf(ctx, base) };
  }
  // Fecha explícita tras el día de la semana («domingo 29 de noviembre»): manda la fecha.
  const explicit = explicitDateAt(ctx, j);
  if (explicit !== null) return { count: j - i + explicit.count, date: explicit.date };
  return { count: j - i, date: partsOf(ctx, base) };
}

function separatorDateAt(ctx: Ctx, i: number): { count: number; date: DateParts; explicit: boolean } | null {
  const f = tok(ctx, i);
  if (f === undefined) return null;
  for (const re of [/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/, /^(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?$/]) {
    const m = re.exec(f);
    if (m === null) continue;
    const year = m[3] !== undefined ? normalizeYear(Number(m[3])) : undefined;
    const date = makeDate(ctx, Number(m[2]), Number(m[1]), year);
    return date === null ? null : { count: 1, date, explicit: true };
  }
  return null;
}

function englishDayMonthAt(ctx: Ctx, i: number): { count: number; date: DateParts; explicit: boolean } | null {
  let j = i;
  let hasThe = false;
  if (tok(ctx, j) === 'the') { hasThe = true; j++; }
  const month = monthOf(tok(ctx, j));
  if (month !== undefined) {
    const dayTok = tok(ctx, j + 1);
    if (dayTok === undefined || !/^\d{1,2}$/.test(dayTok)) return null;
    const date = makeDate(ctx, month, Number(dayTok), undefined);
    return date === null ? null : { count: j + 2 - i, date, explicit: true };
  }
  const numTok = tok(ctx, j);
  if (numTok === undefined || !/^\d{1,2}$/.test(numTok)) return null;
  const day = Number(numTok);
  let k = j + 1;
  let hasOf = false;
  if (tok(ctx, k) === 'of') { hasOf = true; k++; }
  const afterMonth = monthOf(tok(ctx, k));
  if (afterMonth !== undefined) {
    const date = makeDate(ctx, afterMonth, day, undefined);
    return date === null ? null : { count: k - i + 1, date, explicit: true };
  }
  // Un número suelto solo es fecha si lleva «the»; sin marcador queda en el título.
  if (hasOf || !hasThe) return null;
  const date = resolveDayOfMonth(ctx, day);
  return date === null ? null : { count: j - i + 1, date, explicit: true };
}

function dayMonthAt(ctx: Ctx, i: number): { count: number; date: DateParts; explicit: boolean } | null {
  if (language() === 'en') return englishDayMonthAt(ctx, i);
  let j = i;
  let hasEl = false;
  if (tok(ctx, j) === 'el') { hasEl = true; j++; }
  const numTok = tok(ctx, j);
  if (numTok === undefined || !/^\d{1,2}$/.test(numTok)) return null;
  const day = Number(numTok);
  let k = j + 1;
  let hasDe = false;
  if (tok(ctx, k) === 'de') { hasDe = true; k++; }
  const month = monthOf(tok(ctx, k));
  if (month !== undefined) {
    const date = makeDate(ctx, month, day, undefined);
    return date === null ? null : { count: k - i + 1, date, explicit: true };
  }
  // Un número suelto solo es fecha si lleva «el»; sin marcador queda en el título.
  if (hasDe || !hasEl) return null;
  const date = resolveDayOfMonth(ctx, day);
  return date === null ? null : { count: j - i + 1, date, explicit: true };
}

function dateAt(ctx: Ctx, i: number): { count: number; date: DateParts; explicit: boolean } | null {
  return separatorDateAt(ctx, i) ?? dayMonthAt(ctx, i);
}

/** Fecha con mes o con barra/guion; un número suelto («el 29») no cuenta. */
function explicitDateAt(ctx: Ctx, i: number): { count: number; date: DateParts } | null {
  const separated = separatorDateAt(ctx, i);
  if (separated !== null) return separated;
  const dayMonth = dayMonthAt(ctx, i);
  if (dayMonth === null) return null;
  // En castellano el mes va al final; en inglés puede ir delante («May 3»).
  const last = monthOf(tok(ctx, i + dayMonth.count - 1));
  const previous = language() === 'en' ? monthOf(tok(ctx, i + dayMonth.count - 2)) : undefined;
  if (last === undefined && previous === undefined) return null;
  return dayMonth;
}

function parsePartialDate(ctx: Ctx, j: number): { day: number; month: number | null; end: number } | null {
  const m = /^(\d{1,2})$/.exec(tok(ctx, j) ?? '');
  if (m === null) return null;
  let k = j + 1;
  let month: number | null = null;
  if (isOf(tok(ctx, k))) k++;
  const candidate = monthOf(tok(ctx, k));
  if (candidate !== undefined) { month = candidate; k++; }
  return { day: Number(m[1]), month, end: k };
}

function delRangeAt(ctx: Ctx, i: number): { count: number; start: DateParts; end: DateParts } | null {
  const english = language() === 'en';
  if (tok(ctx, i) !== (english ? 'from' : 'del')) return null;
  const s = parsePartialDate(ctx, i + 1);
  if (s === null) return null;
  let j = s.end;
  if (tok(ctx, j) !== (english ? 'to' : 'al')) return null;
  j++;
  const e = parsePartialDate(ctx, j);
  if (e === null) return null;
  j = e.end;
  const sm = s.month ?? e.month;
  const em = e.month ?? s.month;
  const start = sm !== null ? makeDate(ctx, sm, s.day, undefined) : resolveDayOfMonth(ctx, s.day);
  let end = em !== null ? makeDate(ctx, em, e.day, undefined) : resolveDayOfMonth(ctx, e.day);
  if (start === null || end === null) return null;
  if (!before(start, end)) end = nextMonth(end);
  return { count: j - i, start, end };
}

function compactDayRangeAt(ctx: Ctx, i: number): { count: number; start: DateParts; end: DateParts } | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(tok(ctx, i) ?? '');
  if (m === null) return null;
  let k = i + 1;
  let month = monthOf(tok(ctx, k));
  if (month === undefined && isOf(tok(ctx, k))) {
    k++;
    month = monthOf(tok(ctx, k));
  }
  if (month === undefined) return null;
  const start = makeDate(ctx, month, Number(m[1]), undefined);
  let end = makeDate(ctx, month, Number(m[2]), undefined);
  if (start === null || end === null) return null;
  if (!before(start, end)) end = nextMonth(end);
  return { count: k + 1 - i, start, end };
}

function dateRangeAt(ctx: Ctx, i: number): { count: number; start: DateParts; end: DateParts } | null {
  return delRangeAt(ctx, i) ?? compactDayRangeAt(ctx, i);
}

function allDayAt(ctx: Ctx, i: number): number | null {
  if (language() === 'en') {
    return tok(ctx, i) === 'all' && tok(ctx, i + 1) === 'day' ? 2 : null;
  }
  if (tok(ctx, i) === 'todo' && tok(ctx, i + 1) === 'el' && tok(ctx, i + 2) === 'dia') return 3;
  return null;
}

// --- Horas ------------------------------------------------------------------

function clockFromToken(value: string | undefined): Clock | null {
  if (value === undefined) return null;
  let m = /^(\d{1,2})h$/.exec(value);
  if (m !== null) {
    const h = Number(m[1]);
    return h <= 23 ? { hour: h, minute: 0, ampm: false, fixed: false } : null;
  }
  for (const re of [/^(\d{1,2}):(\d{2})$/, /^(\d{1,2})\.(\d{2})$/]) {
    m = re.exec(value);
    if (m !== null) {
      const h = Number(m[1]);
      const mi = Number(m[2]);
      return h <= 23 && mi <= 59 ? { hour: h, minute: mi, ampm: false, fixed: false } : null;
    }
  }
  m = /^(\d{1,2})(am|pm)$/.exec(value);
  if (m !== null) {
    let h = Number(m[1]);
    if (h > 12) return null;
    if (m[2] === 'pm' && h < 12) h += 12;
    if (m[2] === 'am' && h === 12) h = 0;
    return { hour: h, minute: 0, ampm: true, fixed: true };
  }
  if (value === (language() === 'en' ? 'noon' : 'mediodia')) return { hour: 12, minute: 0, ampm: false, fixed: true };
  if (value === (language() === 'en' ? 'midnight' : 'medianoche')) return { hour: 0, minute: 0, ampm: false, fixed: true };
  return null;
}

/** Hora de un extremo de rango: delega en `clockFromToken` y admite el número suelto. */
function clockSide(value: string | undefined): Clock | null {
  const clock = clockFromToken(value);
  if (clock !== null) return clock;
  const m = /^(\d{1,2})$/.exec(value ?? '');
  if (m === null) return null;
  const h = Number(m[1]);
  return h <= 23 ? { hour: h, minute: 0, ampm: false, fixed: false } : null;
}

function periodOf(ctx: Ctx, j: number): { count: number; kind: PeriodKind } | null {
  if (language() === 'en') {
    if (tok(ctx, j) !== 'in' || tok(ctx, j + 1) !== 'the') return null;
    const word = tok(ctx, j + 2);
    const kind: PeriodKind | null = word === 'morning' ? 'manana'
      : word === 'afternoon' ? 'tarde'
        : word === 'evening' || word === 'night' ? 'noche'
          : null;
    return kind === null ? null : { count: 3, kind };
  }
  if (tok(ctx, j) !== 'de' || tok(ctx, j + 1) !== 'la') return null;
  const kind = tok(ctx, j + 2);
  return kind === 'manana' || kind === 'tarde' || kind === 'noche' ? { count: 3, kind } : null;
}

function applyDaypart(hour: number, daypart: PeriodKind | null): number {
  return (daypart === 'tarde' || daypart === 'noche') && hour < 12 ? hour + 12 : hour;
}

// --- Rangos de horas y tiempos ----------------------------------------------

function phraseRangeAt(ctx: Ctx, i: number): RangeResult | null {
  const f = tok(ctx, i);
  const bridge = language() === 'en'
    ? (f === 'from' ? 'to' : f === 'between' ? 'and' : null)
    : (f === 'de' ? 'a' : f === 'entre' ? 'y' : null);
  if (bridge === null) return null;
  let j = i + 1;
  const articles = language() === 'en' ? ['the'] : ['las', 'la'];
  const optionalLas = (): void => {
    if (articles.includes(tok(ctx, j) ?? '')) j++;
  };
  optionalLas();
  const start = clockSide(tok(ctx, j));
  if (start === null) return null;
  j++;
  if (tok(ctx, j) !== bridge) return null;
  j++;
  optionalLas();
  const end = clockSide(tok(ctx, j));
  if (end === null) return null;
  j++;
  const period = periodOf(ctx, j);
  let daypart: PeriodKind | null = null;
  if (period !== null) { daypart = period.kind; j += period.count; }
  return {
    count: j - i,
    start: { hour: start.hour, minute: start.minute },
    end: { hour: end.hour, minute: end.minute },
    daypart,
  };
}

function compactRangeAt(ctx: Ctx, i: number): RangeResult | null {
  const f = tok(ctx, i);
  if (f === undefined) return null;
  const candidates: Array<[number, number, number, number]> = [];
  let m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(f);
  if (m !== null) candidates.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
  m = /^(\d{1,2})-(\d{1,2})h$/.exec(f);
  if (m !== null) candidates.push([Number(m[1]), 0, Number(m[2]), 0]);
  m = /^(\d{1,2})h-(\d{1,2})h$/.exec(f);
  if (m !== null) candidates.push([Number(m[1]), 0, Number(m[2]), 0]);
  if (language() === 'en') {
    m = /^(\d{1,2})-(\d{1,2})$/.exec(f);
    if (m !== null && Number(m[1]) <= 23 && Number(m[2]) <= 23) {
      candidates.push([Number(m[1]), 0, Number(m[2]), 0]);
    }
  }
  for (const [sh, sm, eh, em] of candidates) {
    if (sh > 23 || sm > 59 || eh > 23 || em > 59) return null;
    return { count: 1, start: { hour: sh, minute: sm }, end: { hour: eh, minute: em }, daypart: null };
  }
  return null;
}

function rangeAt(ctx: Ctx, i: number): RangeResult | null {
  return phraseRangeAt(ctx, i) ?? compactRangeAt(ctx, i);
}

function timeAt(ctx: Ctx, i: number): { count: number; time: TimeValue } | null {
  const f = tok(ctx, i);
  if (f === (language() === 'en' ? 'at' : 'a')) {
    let j = i + 1;
    if (language() === 'en') {
      if (tok(ctx, j) === 'the') j++;
    } else {
      if (tok(ctx, j) !== 'las' && tok(ctx, j) !== 'la') return null;
      j++;
    }
    const clock = clockSide(tok(ctx, j));
    if (clock === null) return null;
    j++;
    const period = periodOf(ctx, j);
    const daypart = period === null ? null : period.kind;
    if (period !== null) j += period.count;
    const infer = daypart === null && !clock.ampm && !clock.fixed;
    return { count: j - i, time: { hour: clock.hour, minute: clock.minute, daypart, infer } };
  }
  const plain = /^(\d{1,2})$/.exec(f ?? '');
  if (plain !== null) {
    const period = periodOf(ctx, i + 1);
    if (period === null) return null;
    return { count: 1 + period.count, time: { hour: Number(plain[1]), minute: 0, daypart: period.kind, infer: false } };
  }
  const clock = clockFromToken(f);
  if (clock === null) return null;
  return { count: 1, time: { hour: clock.hour, minute: clock.minute, daypart: null, infer: !clock.ampm && !clock.fixed } };
}

function dayPeriodAt(ctx: Ctx, i: number): { count: number; hour: number; minute: number } | null {
  let j = i;
  if (language() === 'en') {
    if (tok(ctx, j) === 'in') j++;
    if (tok(ctx, j) === 'the') j++;
  } else {
    if (tok(ctx, j) === 'por' || tok(ctx, j) === 'de') j++;
    if (tok(ctx, j) === 'la' || tok(ctx, j) === 'las') j++;
  }
  const value = (language() === 'en' ? DAY_PERIODS_EN : DAY_PERIODS_ES)[tok(ctx, j) ?? ''];
  if (value === undefined) return null;
  return { count: j - i + 1, hour: value.hour, minute: value.minute };
}

// --- Duración ---------------------------------------------------------------

function durationToken(value: string, allowBareHours: boolean): number | null {
  let m = /^(\d{1,2})h(\d{2})$/.exec(value);
  if (m !== null) return Number(m[1]) * 60 + Number(m[2]);
  if (allowBareHours) {
    m = /^(\d{1,2})h$/.exec(value);
    if (m !== null) return Number(m[1]) * 60;
  }
  m = /^(\d{1,3})min$/.exec(value);
  return m !== null ? Number(m[1]) : null;
}

function unitMinutes(value: string | undefined): number | null {
  const [hours, minutes] = language() === 'en'
    ? [['hour', 'hours'], ['min', 'minute', 'minutes']]
    : [['hora', 'horas'], ['min', 'minuto', 'minutos']];
  if (hours.includes(value ?? '')) return 60;
  if (minutes.includes(value ?? '')) return 1;
  return null;
}

function durationAt(ctx: Ctx, i: number): { count: number; minutes: number } | null {
  const intro = tok(ctx, i) === (language() === 'en' ? 'for' : 'durante');
  if (intro) {
    const next = tok(ctx, i + 1);
    const direct = next === undefined ? null : durationToken(next, true);
    if (direct !== null) return { count: 2, minutes: direct };
    const num = /^(\d{1,3})$/.exec(next ?? '');
    const unit = unitMinutes(tok(ctx, i + 2));
    return num !== null && unit !== null ? { count: 3, minutes: Number(num[1]) * unit } : null;
  }
  const f = tok(ctx, i);
  if (f === undefined) return null;
  const direct = durationToken(f, false);
  if (direct !== null) return { count: 1, minutes: direct };
  const num = /^(\d{1,3})$/.exec(f);
  const unit = unitMinutes(tok(ctx, i + 1));
  return num !== null && unit !== null ? { count: 2, minutes: Number(num[1]) * unit } : null;
}

// --- Repetición -------------------------------------------------------------

function parseDayList(ctx: Ctx, start: number): { list: Weekday[]; end: number } | null {
  let j = start;
  const list: Weekday[] = [];
  const first = weekdayOf(tok(ctx, j));
  if (first === undefined) return null;
  list.push(WEEKDAY_LABELS[first - 1] ?? 'MO');
  j++;
  for (;;) {
    let k = j;
    if (tok(ctx, k) === (language() === 'en' ? 'and' : 'y')) k++;
    const wd = weekdayOf(tok(ctx, k));
    if (wd === undefined) break;
    list.push(WEEKDAY_LABELS[wd - 1] ?? 'MO');
    j = k + 1;
  }
  return { list, end: j };
}

function makeRule(freq: RecurrenceRule['freq'], interval: number, byDay: Weekday[]): RecurrenceRule {
  return { freq, interval, byDay, byMonthDay: null, bySetPos: null, until: null, count: null, raw: null };
}

function recurrenceAt(ctx: Ctx, i: number): { count: number; rule: RecurrenceRule } | null {
  const f = tok(ctx, i);
  if (language() === 'en') {
    if (f === 'every') {
      let j = i + 1;
      let interval = 1;
      if (tok(ctx, j) !== undefined && /^\d{1,2}$/.test(tok(ctx, j) ?? '')) { interval = Number(tok(ctx, j)); j++; }
      const unit = tok(ctx, j);
      if (unit === 'day' || unit === 'days') return { count: j + 1 - i, rule: makeRule('DAILY', interval, []) };
      if (unit === 'week' || unit === 'weeks') return { count: j + 1 - i, rule: makeRule('WEEKLY', interval, []) };
      if (unit === 'month' || unit === 'months') return { count: j + 1 - i, rule: makeRule('MONTHLY', interval, []) };
      if (unit === 'year' || unit === 'years') return { count: j + 1 - i, rule: makeRule('YEARLY', interval, []) };
      const days = parseDayList(ctx, j);
      return days === null ? null : { count: days.end - i, rule: makeRule('WEEKLY', 1, days.list) };
    }
    if (f === 'daily') return { count: 1, rule: makeRule('DAILY', 1, []) };
    if (f === 'weekly') return { count: 1, rule: makeRule('WEEKLY', 1, []) };
    if (f === 'monthly') return { count: 1, rule: makeRule('MONTHLY', 1, []) };
    if (f === 'yearly' || f === 'annually') return { count: 1, rule: makeRule('YEARLY', 1, []) };
    return null;
  }
  if (f === 'cada') {
    let j = i + 1;
    let interval = 1;
    if (tok(ctx, j) !== undefined && /^\d{1,2}$/.test(tok(ctx, j) ?? '')) { interval = Number(tok(ctx, j)); j++; }
    const unit = tok(ctx, j);
    if (unit === 'dia' || unit === 'dias') return { count: j + 1 - i, rule: makeRule('DAILY', interval, []) };
    if (unit === 'semana' || unit === 'semanas') return { count: j + 1 - i, rule: makeRule('WEEKLY', interval, []) };
    if (unit === 'mes' || unit === 'meses') return { count: j + 1 - i, rule: makeRule('MONTHLY', interval, []) };
    if (unit === 'ano' || unit === 'anos') return { count: j + 1 - i, rule: makeRule('YEARLY', interval, []) };
    const days = parseDayList(ctx, j);
    return days === null ? null : { count: days.end - i, rule: makeRule('WEEKLY', 1, days.list) };
  }
  if (f === 'todos' || f === 'todas') {
    let j = i + 1;
    if (tok(ctx, j) !== 'los' && tok(ctx, j) !== 'las') return null;
    j++;
    if (tok(ctx, j) === 'dias') return { count: j + 1 - i, rule: makeRule('DAILY', 1, []) };
    const days = parseDayList(ctx, j);
    return days === null ? null : { count: days.end - i, rule: makeRule('WEEKLY', 1, days.list) };
  }
  if (f === 'semanal') return { count: 1, rule: makeRule('WEEKLY', 1, []) };
  if (f === 'mensual') return { count: 1, rule: makeRule('MONTHLY', 1, []) };
  if (f === 'anual') return { count: 1, rule: makeRule('YEARLY', 1, []) };
  return null;
}

// --- Marcadores -------------------------------------------------------------

function calendarAt(ctx: Ctx, i: number): { count: number; id: string } | null {
  const f = tok(ctx, i);
  if (f === undefined || !f.startsWith('#')) return null;
  const query = f.slice(1);
  if (query === '') return null;
  for (const cal of ctx.calendars) {
    const name = foldText(cal.name);
    if (name.startsWith(query) || name.split(/\s+/).some((word) => word.startsWith(query))) {
      return { count: 1, id: cal.id };
    }
  }
  return null;
}

function isStrongStart(ctx: Ctx, i: number): boolean {
  if (tok(ctx, i) === undefined) return false;
  if (relativeDayAt(ctx, i) !== null) return true;
  if (dateRangeAt(ctx, i) !== null) return true;
  if (weekdayAt(ctx, i) !== null) return true;
  const date = dateAt(ctx, i);
  if (date !== null && date.explicit) return true;
  if (allDayAt(ctx, i) !== null) return true;
  if (recurrenceAt(ctx, i) !== null) return true;
  if (timeAt(ctx, i) !== null) return true;
  if (rangeAt(ctx, i) !== null) return true;
  if (durationAt(ctx, i) !== null) return true;
  if (dayPeriodAt(ctx, i) !== null) return true;
  const f = tok(ctx, i) ?? '';
  return f.startsWith('#') || f.startsWith('@');
}

function locationAt(ctx: Ctx, i: number): { count: number; from: number; to: number; value: string } | null {
  if (tok(ctx, i)?.startsWith('@') !== true) return null;
  let j = i + 1;
  while (j < ctx.n && !isStrongStart(ctx, j)) j++;
  const first = ctx.tokens[i];
  const last = ctx.tokens[j - 1];
  if (first === undefined || last === undefined) return null;
  return { count: j - i, from: first.start, to: last.end, value: ctx.text.slice(first.start + 1, last.end).trim() };
}

// --- Resolución de horas ----------------------------------------------------

function resolveTime(value: TimeValue, date: DateParts, ctx: Ctx): { hour: number; minute: number } {
  let hour = value.hour;
  if (value.daypart !== null) {
    hour = applyDaypart(hour, value.daypart);
  } else if (value.infer && hour >= 1 && hour <= 7) {
    hour += 12; // 1..7 sin marcador: siempre por la tarde.
  } else if (value.infer && hour >= 8 && hour <= 11) {
    const candidate = zonedToUtc({ year: date.year, month: date.month, day: date.day, hour, minute: value.minute }, ctx.tz);
    const isToday = date.year === ctx.today.year && date.month === ctx.today.month && date.day === ctx.today.day;
    if (isToday && candidate < ctx.now) hour += 12;
  }
  return { hour, minute: value.minute };
}

// --- Resolución de límites --------------------------------------------------

interface BoundsInput {
  target: DateParts | null;
  endTarget: DateParts | null;
  timeStart: TimeValue | null;
  timeEnd: { hour: number; minute: number } | null;
  durationMinutes: number | null;
  allDayFlag: boolean;
  recurrence: RecurrenceRule | null;
}

function startDate(ctx: Ctx, b: BoundsInput): DateParts {
  if (b.recurrence !== null && b.recurrence.freq === 'WEEKLY' && b.recurrence.byDay.length > 0 && b.target === null) {
    let best: { diff: number; date: DateParts } | null = null;
    for (const day of b.recurrence.byDay) {
      const num = WEEKDAY_LABELS.indexOf(day) + 1;
      const diff = (num - ctx.p.weekday + 7) % 7;
      if (best === null || diff < best.diff) best = { diff, date: partsOf(ctx, addDays(startOfDay(ctx.now, ctx.tz), diff, ctx.tz)) };
    }
    if (best !== null) return best.date;
  }
  return b.target ?? ctx.today;
}

function resolveBounds(ctx: Ctx, b: BoundsInput, defaultDurationMinutes: number): { allDay: boolean; start: number; end: number } {
  const date = startDate(ctx, b);
  const isAllDay = b.allDayFlag || b.timeStart === null;
  let start: number;
  if (isAllDay) {
    start = zonedToUtc(date, ctx.tz);
  } else {
    const resolved = resolveTime(b.timeStart ?? { hour: 0, minute: 0, daypart: null, infer: false }, date, ctx);
    start = zonedToUtc({ year: date.year, month: date.month, day: date.day, hour: resolved.hour, minute: resolved.minute }, ctx.tz);
  }
  let end: number;
  if (isAllDay) {
    const lastDay = b.endTarget !== null ? zonedToUtc(b.endTarget, ctx.tz) : start;
    end = addDays(lastDay, 1, ctx.tz);
  } else if (b.timeEnd !== null) {
    let endDate = date;
    const candidate = zonedToUtc({ year: date.year, month: date.month, day: date.day, hour: b.timeEnd.hour, minute: b.timeEnd.minute }, ctx.tz);
    if (candidate <= start) endDate = partsOf(ctx, addDays(startOfDay(start, ctx.tz), 1, ctx.tz));
    end = zonedToUtc({ year: endDate.year, month: endDate.month, day: endDate.day, hour: b.timeEnd.hour, minute: b.timeEnd.minute }, ctx.tz);
  } else {
    end = start + (b.durationMinutes ?? defaultDurationMinutes) * 60_000;
  }
  return { allDay: isAllDay, start, end };
}

// --- Entrada pública --------------------------------------------------------

export function parseQuick(
  text: string,
  now: number,
  tz: string,
  calendars: QuickCalendar[],
  defaultDurationMinutes = 60,
): QuickResult {
  const tokens = tokenize(text);
  const p = zonedParts(now, tz);
  const ctx: Ctx = {
    text,
    tokens,
    n: tokens.length,
    calendars,
    now,
    tz,
    p,
    today: { year: p.year, month: p.month, day: p.day },
  };

  const used = new Array<boolean>(ctx.n).fill(false);
  const removed = new Array<boolean>(ctx.n).fill(false);
  const spans: QuickResult['spans'] = [];

  let target: DateParts | null = null;
  let endTarget: DateParts | null = null;
  let dateSet = false;
  let timeStart: TimeValue | null = null;
  let timeEnd: { hour: number; minute: number } | null = null;
  let durationMinutes: number | null = null;
  let allDayFlag = false;
  let recurrence: RecurrenceRule | null = null;
  let calendarId: string | null = null;
  let location: string | null = null;

  let i = 0;
  /** Marca los tokens consumidos, registra su span y avanza el cursor. */
  const consume = (count: number, kind: SpanKind): void => {
    const first = ctx.tokens[i];
    const last = ctx.tokens[i + count - 1];
    if (first !== undefined && last !== undefined) spans.push({ from: first.start, to: last.end, kind });
    for (let k = 0; k < count; k++) used[i + k] = true;
    i += count;
  };

  while (i < ctx.n) {
    if (used[i]) { i++; continue; }

    if (!dateSet) {
      const rel = relativeDayAt(ctx, i);
      if (rel !== null) {
        target = partsOf(ctx, addDays(startOfDay(now, tz), rel.offset, tz));
        dateSet = true;
        consume(rel.count, 'date');
        continue;
      }
      const dr = dateRangeAt(ctx, i);
      if (dr !== null) {
        target = dr.start;
        endTarget = dr.end;
        dateSet = true;
        consume(dr.count, 'date');
        continue;
      }
      const wd = weekdayAt(ctx, i);
      if (wd !== null) {
        target = wd.date;
        dateSet = true;
        consume(wd.count, 'date');
        continue;
      }
      const date = dateAt(ctx, i);
      if (date !== null) {
        target = date.date;
        dateSet = true;
        consume(date.count, 'date');
        continue;
      }
    }

    const allDay = allDayAt(ctx, i);
    if (allDay !== null) { allDayFlag = true; consume(allDay, 'date'); continue; }

    const rec = recurrenceAt(ctx, i);
    if (rec !== null) { recurrence = rec.rule; consume(rec.count, 'recurrence'); continue; }

    const range = rangeAt(ctx, i);
    if (range !== null) {
      timeStart = { hour: applyDaypart(range.start.hour, range.daypart), minute: range.start.minute, daypart: range.daypart, infer: false };
      timeEnd = { hour: applyDaypart(range.end.hour, range.daypart), minute: range.end.minute };
      consume(range.count, 'time');
      continue;
    }

    const dur = durationAt(ctx, i);
    if (dur !== null) { durationMinutes = dur.minutes; consume(dur.count, 'duration'); continue; }

    const time = timeAt(ctx, i);
    if (time !== null) { timeStart = time.time; consume(time.count, 'time'); continue; }

    if (dateSet) {
      const period = dayPeriodAt(ctx, i);
      if (period !== null) {
        timeStart = { hour: period.hour, minute: period.minute, daypart: null, infer: false };
        consume(period.count, 'time');
        continue;
      }
    }

    const cal = calendarAt(ctx, i);
    if (cal !== null) { calendarId = cal.id; consume(cal.count, 'calendar'); continue; }

    const loc = locationAt(ctx, i);
    if (loc !== null) { location = loc.value; consume(loc.count, 'location'); continue; }

    i++;
  }

  // Conectores sueltos junto a fragmentos reconocidos se eliminan del título.
  for (let k = 0; k < ctx.n; k++) {
    if (used[k] || !isConnector(tok(ctx, k))) continue;
    if ((k > 0 && used[k - 1]) || (k + 1 < ctx.n && used[k + 1])) removed[k] = true;
  }

  const kept: string[] = [];
  for (let k = 0; k < ctx.n; k++) {
    const token = ctx.tokens[k];
    if (token !== undefined && !used[k] && !removed[k]) kept.push(text.slice(token.start, token.end));
  }
  const title = kept.join(' ');

  const bounds = resolveBounds(
    ctx,
    { target, endTarget, timeStart, timeEnd, durationMinutes, allDayFlag, recurrence },
    defaultDurationMinutes,
  );
  return { title, allDay: bounds.allDay, start: bounds.start, end: bounds.end, recurrence, calendarId, location, spans };
}
