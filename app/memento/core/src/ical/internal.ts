// Utilidades internas del módulo `ical`: lectura tolerante de iCalendar,
// conversión de horas a instantes y manejo de componentes con ical.js.
// No forma parte de la interfaz pública.

import ICAL from 'ical.js';
import { t } from '../i18n/index.ts';
import type { Alarm, EventStatus, RecurrenceRule, Weekday } from '../model.ts';
import { addDays, fromDayKey, isValidTimeZone, zonedParts, zonedToUtc } from '../time.ts';
import { IcsError } from './error.ts';

export type ICalComponent = InstanceType<typeof ICAL.Component>;
export type ICalProperty = InstanceType<typeof ICAL.Property>;
export type ICalTime = InstanceType<typeof ICAL.Time>;

const DAY_MS = 86_400_000;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

/** Marca temporal UTC `YYYYMMDDTHHMMSSZ`. */
export function utcStamp(ms: number): string {
  const d = new Date(ms);
  return `${pad4(d.getUTCFullYear())}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

/** Hora local de pared en una zona, `YYYYMMDDTHHMMSS`. */
export function wallStamp(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${pad4(p.year)}${pad2(p.month)}${pad2(p.day)}T${pad2(p.hour)}${pad2(p.minute)}${pad2(p.second)}`;
}

/** Fecha local de pared en una zona, `YYYYMMDD`. */
export function dateStamp(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${pad4(p.year)}${pad2(p.month)}${pad2(p.day)}`;
}

/**
 * Normaliza saltos de línea y despliega iCalendar de forma tolerante:
 * además del plegado RFC 5545 (continuación con espacio o tabulador),
 * une líneas sin `:` que Zoho emite como continuación sin el espacio.
 */
export function unfoldIcs(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (line === '') {
      out.push('');
      continue;
    }
    if (/^[ \t]/.test(line) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
      continue;
    }
    if (!/^[A-Za-z0-9-]+(;[^:]*)?:/.test(line) && out.length > 0) {
      out[out.length - 1] += line;
      continue;
    }
    out.push(line);
  }
  return out.join('\r\n');
}

function parseDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function readErrorMessage(href: string | null, error: unknown): string {
  const where = href ?? t('(sin href)');
  return t('No se pudo leer el evento {href}: {detail}. El recurso se ignora hasta que cambie en el servidor.', {
    href: where,
    detail: parseDetail(error),
  });
}

export function occurrenceErrorMessage(id: string): string {
  return t('La ocurrencia {id} ya no existe en el evento; vuelve a sincronizar.', { id });
}

/** Analiza un texto iCalendar y devuelve su VCALENDAR. Lanza IcsError si no se puede. */
export function rootFromIcs(ics: string, href: string | null): ICalComponent {
  let parsed: unknown;
  try {
    parsed = ICAL.parse(unfoldIcs(ics));
  } catch (error) {
    throw new IcsError(readErrorMessage(href, error), href);
  }
  let component: ICalComponent;
  try {
    component = new ICAL.Component(parsed as unknown[]);
  } catch (error) {
    throw new IcsError(readErrorMessage(href, error), href);
  }
  if (!component || typeof component.name !== 'string') {
    throw new IcsError(readErrorMessage(href, t('no es un calendario')), href);
  }
  return component;
}

export function cloneComponent(comp: ICalComponent): ICalComponent {
  return new ICAL.Component(JSON.parse(JSON.stringify(comp.jCal)) as unknown[]);
}

export function serialize(root: ICalComponent): string {
  return ICAL.stringify(root.jCal);
}

export function normalizeUid(uid: string): string {
  return uid.includes('@') ? uid : `${uid}@memento`;
}

export function yearsOf(ms: number, tz: string): number {
  return zonedParts(ms, tz).year;
}

// --- Componentes VEVENT ------------------------------------------------------

export function veventsOf(root: ICalComponent): ICalComponent[] {
  return root.getAllSubcomponents('vevent');
}

export function isExceptionComponent(comp: ICalComponent): boolean {
  return comp.hasProperty('recurrence-id');
}

export function masterOf(root: ICalComponent): ICalComponent | null {
  for (const vevent of veventsOf(root)) {
    if (!isExceptionComponent(vevent)) return vevent;
  }
  return null;
}

export function exceptionsOf(root: ICalComponent): ICalComponent[] {
  return veventsOf(root).filter(isExceptionComponent);
}

// --- Propiedades y tiempos ---------------------------------------------------

export function tzidOf(prop: ICalProperty | null): string | null {
  if (prop === null) return null;
  const value = prop.getFirstParameter('tzid');
  return typeof value === 'string' && value !== '' ? value : null;
}

export function timeOf(prop: ICalProperty | null): ICalTime | null {
  if (prop === null) return null;
  const value = prop.getFirstValue();
  return value instanceof ICAL.Time ? value : null;
}

/** Instante (ms) de un ICAL.Time aplicando las reglas de zonas del contrato. */
export function epochOfTime(time: ICalTime, tzid: string | null, displayTz: string, root: ICalComponent): number {
  const parts = {
    year: time.year,
    month: time.month,
    day: time.day,
    hour: time.hour,
    minute: time.minute,
    second: time.second,
  };
  if (time.isDate) return fromDayKey(`${pad4(time.year)}-${pad2(time.month)}-${pad2(time.day)}`, displayTz);
  const zoneId = time.zone ? time.zone.tzid : 'floating';
  if (time.zone === ICAL.Timezone.utcTimezone || zoneId === 'UTC') {
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  }
  if (tzid !== null && isValidTimeZone(tzid)) {
    return zonedToUtc(parts, tzid);
  }
  if (time.zone && zoneId !== 'floating' && zoneId !== 'local') {
    const utc = time.convertToZone(ICAL.Timezone.utcTimezone);
    return utc.toUnixTime() * 1000;
  }
  return zonedToUtc(parts, displayTz);
}

export function epochOfProperty(prop: ICalProperty | null, displayTz: string, root: ICalComponent): number | null {
  const time = timeOf(prop);
  if (time === null) return null;
  return epochOfTime(time, tzidOf(prop), displayTz, root);
}

/** Formato normalizado de un tiempo: fecha `YYYYMMDD` o instante UTC `YYYYMMDDTHHMMSSZ`. */
export function stampOfTime(time: ICalTime, tzid: string | null, displayTz: string, root: ICalComponent): string {
  if (time.isDate) return `${pad4(time.year)}${pad2(time.month)}${pad2(time.day)}`;
  return utcStamp(epochOfTime(time, tzid, displayTz, root));
}

export function stampOfProperty(prop: ICalProperty | null, displayTz: string, root: ICalComponent): string | null {
  const time = timeOf(prop);
  if (time === null) return null;
  return stampOfTime(time, tzidOf(prop), displayTz, root);
}

export interface ComponentRange {
  start: number;
  end: number;
  allDay: boolean;
}

/** Rango de un VEVENT concreto (maestro o excepción), ya ocurrencia. */
export function rangeOfComponent(comp: ICalComponent, displayTz: string, root: ICalComponent): ComponentRange {
  const startProp = comp.getFirstProperty('dtstart');
  const startTime = timeOf(startProp);
  const allDay = startTime !== null && startTime.isDate;
  const tzid = tzidOf(startProp);
  const start = startTime === null ? 0 : epochOfTime(startTime, tzid, displayTz, root);
  const endProp = comp.getFirstProperty('dtend');
  const endTime = timeOf(endProp);
  let end: number;
  if (endTime !== null) {
    end = epochOfTime(endTime, tzidOf(endProp), displayTz, root);
  } else {
    const durationProp = comp.getFirstProperty('duration');
    const duration = durationProp === null ? null : durationProp.getFirstValue();
    if (duration instanceof ICAL.Duration) {
      end = start + duration.toSeconds() * 1000;
    } else if (allDay) {
      end = addDays(start, 1, displayTz);
    } else {
      end = start;
    }
  }
  return { start, end, allDay };
}

// --- Valores de presentación ------------------------------------------------

export function titleOf(comp: ICalComponent): string {
  const value = comp.getFirstPropertyValue('summary');
  const title = typeof value === 'string' ? value : '';
  return title === '' ? t('(Sin título)') : title;
}

export function textOf(comp: ICalComponent, name: string): string {
  const value = comp.getFirstPropertyValue(name);
  return typeof value === 'string' ? value : '';
}

export function statusOf(comp: ICalComponent): EventStatus {
  const value = String(comp.getFirstPropertyValue('status') ?? '').toUpperCase();
  if (value === 'CANCELLED') return 'cancelled';
  if (value === 'TENTATIVE') return 'tentative';
  return 'confirmed';
}

export function statusToIcs(status: EventStatus): string {
  if (status === 'cancelled') return 'CANCELLED';
  if (status === 'tentative') return 'TENTATIVE';
  return 'CONFIRMED';
}

export function alarmsOf(comp: ICalComponent): Alarm[] {
  const alarms: Alarm[] = [];
  for (const valarm of comp.getAllSubcomponents('valarm')) {
    const trigger = valarm.getFirstProperty('trigger');
    if (trigger === null) continue;
    if (trigger.getFirstParameter('value') === 'DATE-TIME') continue;
    const related = trigger.getFirstParameter('related');
    if (typeof related === 'string' && related.toUpperCase() === 'END') continue;
    const duration = trigger.getFirstValue();
    if (!(duration instanceof ICAL.Duration)) continue;
    const seconds = duration.toSeconds();
    if (seconds > 0) continue;
    alarms.push({ minutesBefore: Math.round(Math.abs(seconds) / 60) });
  }
  return alarms;
}

// --- Reglas de recurrencia ---------------------------------------------------

const WEEKDAYS: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function weekdayOf(value: string): Weekday | null {
  return (WEEKDAYS as string[]).includes(value) ? (value as Weekday) : null;
}

export function recurrenceRuleFrom(comp: ICalComponent, displayTz: string, root: ICalComponent): RecurrenceRule | null {
  const prop = comp.getFirstProperty('rrule');
  if (prop === null) return null;
  const value = prop.getFirstValue();
  if (!(value instanceof ICAL.Recur)) return null;
  const recur = value;
  const parts = recur.parts;
  const freq: RecurrenceRule['freq'] =
    recur.freq === 'DAILY' || recur.freq === 'WEEKLY' || recur.freq === 'MONTHLY' || recur.freq === 'YEARLY'
      ? recur.freq
      : 'DAILY';
  const representableFreq = recur.freq === 'DAILY' || recur.freq === 'WEEKLY' || recur.freq === 'MONTHLY' || recur.freq === 'YEARLY';
  const byDay: Weekday[] = [];
  let bySetPos: RecurrenceRule['bySetPos'] = null;
  for (const entry of parts.BYDAY ?? []) {
    const match = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(entry);
    if (match === null) continue;
    const day = weekdayOf(match[2] ?? '');
    if (day === null) continue;
    if (match[1] && freq === 'MONTHLY') {
      bySetPos = { pos: Number(match[1]), day };
    } else {
      byDay.push(day);
    }
  }
  const monthDays = parts.BYMONTHDAY ?? [];
  const byMonthDay = monthDays.length > 0 ? monthDays[0] ?? null : null;
  const setPositions = parts.BYSETPOS ?? [];
  const unrepresentable =
    !representableFreq ||
    (parts.BYMONTH !== undefined && recur.freq !== 'YEARLY') ||
    parts.BYHOUR !== undefined ||
    parts.BYMINUTE !== undefined ||
    parts.BYSECOND !== undefined ||
    parts.BYYEARDAY !== undefined ||
    parts.BYWEEKNO !== undefined ||
    setPositions.length > 1 ||
    monthDays.length > 1;
  let until: number | null = null;
  if (recur.until) until = epochOfTime(recur.until, null, displayTz, root);
  return {
    freq,
    interval: recur.interval >= 1 ? recur.interval : 1,
    byDay,
    byMonthDay,
    bySetPos,
    until,
    count: recur.count ?? null,
    raw: unrepresentable ? recur.toString() : null,
  };
}

export function rruleString(rule: RecurrenceRule, allDay: boolean, tz: string): string {
  if (rule.raw !== null) return rule.raw;
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval !== 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay.length > 0) parts.push(`BYDAY=${rule.byDay.join(',')}`);
  if (rule.byMonthDay !== null) parts.push(`BYMONTHDAY=${rule.byMonthDay}`);
  if (rule.bySetPos !== null) parts.push(`BYDAY=${rule.bySetPos.pos}${rule.bySetPos.day}`);
  if (rule.until !== null) {
    parts.push(`UNTIL=${allDay ? dateStamp(rule.until, tz) : utcStamp(rule.until)}`);
  } else if (rule.count !== null) {
    parts.push(`COUNT=${rule.count}`);
  }
  return parts.join(';');
}

// --- Escritura de propiedades ------------------------------------------------

export function setTextProp(comp: ICalComponent, name: string, value: string): void {
  comp.removeAllProperties(name);
  comp.updatePropertyWithValue(name, value);
}

export function setUtcProp(comp: ICalComponent, name: string, ms: number): void {
  comp.removeAllProperties(name);
  comp.addProperty(ICAL.Property.fromString(`${name.toUpperCase()}:${utcStamp(ms)}`));
}

export function setDateTimeProp(comp: ICalComponent, name: string, ms: number, tz: string, allDay: boolean): void {
  comp.removeAllProperties(name);
  if (allDay) {
    comp.addProperty(ICAL.Property.fromString(`${name.toUpperCase()};VALUE=DATE:${dateStamp(ms, tz)}`));
  } else if (tz === 'UTC') {
    comp.addProperty(ICAL.Property.fromString(`${name.toUpperCase()}:${utcStamp(ms)}`));
  } else {
    comp.addProperty(ICAL.Property.fromString(`${name.toUpperCase()};TZID=${tz}:${wallStamp(ms, tz)}`));
  }
}

export function addStampProp(comp: ICalComponent, name: string, stamp: string): void {
  comp.removeAllProperties(name);
  const line = stamp.includes('T')
    ? `${name.toUpperCase()}:${stamp}`
    : `${name.toUpperCase()};VALUE=DATE:${stamp}`;
  comp.addProperty(ICAL.Property.fromString(line));
}

export function addExdate(comp: ICalComponent, stamp: string): void {
  const line = stamp.includes('T')
    ? `EXDATE:${stamp}`
    : `EXDATE;VALUE=DATE:${stamp}`;
  comp.addProperty(ICAL.Property.fromString(line));
}

export function bumpSequence(comp: ICalComponent): void {
  const raw = comp.getFirstPropertyValue('sequence');
  const current = typeof raw === 'number' ? raw : Number(raw ?? 0);
  comp.updatePropertyWithValue('sequence', Number.isFinite(current) ? current + 1 : 1);
}

// --- Zonas horarias ----------------------------------------------------------

function offsetAt(ms: number, tzid: string): number {
  const p = zonedParts(ms, tzid);
  // Intl solo da precisión de segundo: se redondea el instante a segundos para
  // que todos los valores de un mismo segundo devuelvan el mismo desfase.
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

function formatOffset(ms: number): string {
  const sign = ms < 0 ? '-' : '+';
  const totalMinutes = Math.round(Math.abs(ms) / 60_000);
  return `${sign}${pad2(Math.floor(totalMinutes / 60))}${pad2(totalMinutes % 60)}`;
}

interface Transition {
  at: number;
  from: number;
  to: number;
}

function findTransitions(tzid: string, startYear: number, endYear: number): Transition[] {
  const start = Date.UTC(startYear, 0, 1);
  const end = Date.UTC(endYear, 0, 1);
  const step = 3_600_000;
  const transitions: Transition[] = [];
  let previous = offsetAt(start, tzid);
  for (let t = start + step; t <= end; t += step) {
    const current = offsetAt(t, tzid);
    if (current !== previous) {
      let low = t - step;
      let high = t;
      while (high - low > 1000) {
        const mid = Math.floor((low + high) / 2);
        if (offsetAt(mid, tzid) === previous) low = mid;
        else high = mid;
      }
      transitions.push({ at: high, from: previous, to: current });
      previous = current;
      if (transitions.length >= 8) break;
    }
  }
  return transitions;
}

const vtimezoneCache = new Map<string, ICalComponent>();

/**
 * Regla anual de una observancia: mes y día de la semana con su ordinal
 * (último = -1). Suficiente para los cambios de hora de las zonas IANA.
 */
function yearlyRule(localMs: number): string {
  const date = new Date(localMs);
  const month = date.getUTCMonth() + 1;
  const weekday = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][date.getUTCDay()] ?? 'SU';
  const day = date.getUTCDate();
  const ordinal = day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : day <= 28 ? 4 : -1;
  return `FREQ=YEARLY;BYMONTH=${month};BYDAY=${ordinal}${weekday}`;
}

/**
 * Genera un VTIMEZONE con las transiciones de Intl del año indicado y el siguiente.
 * Cada observancia lleva una RRULE anual para que no caduque a los dos años.
 */
export function buildVtimezone(tzid: string, year: number): ICalComponent {
  const key = `${tzid}|${year}`;
  const cached = vtimezoneCache.get(key);
  if (cached) return cloneComponent(cached);
  const lines = ['BEGIN:VTIMEZONE', `TZID:${tzid}`];
  const transitions = findTransitions(tzid, year, year + 2);
  if (transitions.length === 0) {
    const offset = formatOffset(offsetAt(Date.UTC(year, 0, 1), tzid));
    lines.push('BEGIN:STANDARD', `TZOFFSETFROM:${offset}`, `TZOFFSETTO:${offset}`, 'DTSTART:19700101T000000', 'END:STANDARD');
  } else {
    const emitted = new Set<string>();
    for (const transition of transitions) {
      const kind = transition.to > transition.from ? 'DAYLIGHT' : 'STANDARD';
      if (emitted.has(kind)) continue;
      emitted.add(kind);
      const local = transition.at + transition.from;
      lines.push(
        `BEGIN:${kind}`,
        `TZOFFSETFROM:${formatOffset(transition.from)}`,
        `TZOFFSETTO:${formatOffset(transition.to)}`,
        `DTSTART:${wallStamp(local, 'UTC')}`,
        `RRULE:${yearlyRule(local)}`,
        `END:${kind}`,
      );
    }
  }
  lines.push('END:VTIMEZONE');
  let component: ICalComponent;
  try {
    component = ICAL.Component.fromString(`${lines.join('\r\n')}\r\n`);
  } catch (error) {
    throw new IcsError(readErrorMessage(tzid, error), null);
  }
  vtimezoneCache.set(key, component);
  return cloneComponent(component);
}

export function findVtimezone(root: ICalComponent, tzid: string): ICalComponent | null {
  for (const vtimezone of root.getAllSubcomponents('vtimezone')) {
    if (vtimezone.getFirstPropertyValue('tzid') === tzid) return vtimezone;
  }
  return null;
}

/** Añade el VTIMEZONE del borrador si es una zona IANA y aún no está. */
export function ensureDraftVtimezone(root: ICalComponent, timezone: string, allDay: boolean, start: number): void {
  if (allDay || timezone === 'UTC' || !isValidTimeZone(timezone)) return;
  if (findVtimezone(root, timezone) !== null) return;
  root.addSubcomponent(buildVtimezone(timezone, yearsOf(start, timezone)));
}

function collectTzids(comp: ICalComponent, tzids: Set<string>): void {
  for (const prop of comp.getAllProperties()) {
    const tzid = tzidOf(prop);
    if (tzid !== null) tzids.add(tzid);
  }
  for (const child of comp.getAllSubcomponents()) collectTzids(child, tzids);
}

/** tzids referenciados por un componente y sus descendientes. */
export function tzidsOf(comp: ICalComponent): string[] {
  const tzids = new Set<string>();
  collectTzids(comp, tzids);
  return [...tzids];
}

export function baseCalendarProps(name?: string): unknown[] {
  const props: unknown[] = [
    ['version', {}, 'text', '2.0'],
    ['prodid', {}, 'text', '-//Memento//Memento//ES'],
  ];
  if (name !== undefined) props.push(['x-wr-calname', {}, 'unknown', name]);
  return props;
}

export { DAY_MS };
