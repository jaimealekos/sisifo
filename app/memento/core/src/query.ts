// Consultas de lectura sobre la caché: ocurrencias, densidad, búsqueda y alarmas.
// No usa node:fs: de store solo importa el tipo (import type).

import { locale } from './i18n/index.ts';
import type { CalendarConfig, Occurrence, StoredResource, TimeRange } from './model.ts';
import type { CacheStore } from './store/index.ts';
import { expandResource } from './ical/index.ts';
import { addDays, addMonths, dayKey, startOfDay, startOfMonth } from './time.ts';

export interface DueAlarm {
  key: string; // `${occurrence.key}|${minutesBefore}`
  occurrence: Occurrence;
  fireAt: number;
}

const MS_PER_MINUTE = 60_000;
const MONTHS_SEARCH_BACK = 12;
const MONTHS_SEARCH_FORWARD = 24;
const DAYS_ALARM_MARGIN = 7;
const MAX_DENSITY_COLORS = 3;

/** Redondea el intervalo a meses completos (en la zona de presentación) para memorizar. */
function roundToMonths(range: TimeRange, tz: string): TimeRange {
  return {
    start: startOfMonth(range.start, tz),
    end: addMonths(startOfMonth(range.end, tz), 1, tz),
  };
}

function overlaps(occ: Occurrence, range: TimeRange): boolean {
  return occ.start < range.end && occ.end > range.start;
}

/** allDay primero, luego inicio y luego título. */
function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if (a.start !== b.start) return a.start - b.start;
  return a.title.localeCompare(b.title, locale());
}

/** Quita tildes y mayúsculas para comparar texto. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** De dos ocurrencias de una serie, la futura más próxima; si no hay, la pasada más reciente. */
function closerToNow(current: Occurrence | undefined, candidate: Occurrence, now: number): Occurrence {
  if (current === undefined) return candidate;
  const currentFuture = current.start >= now;
  const candidateFuture = candidate.start >= now;
  if (currentFuture !== candidateFuture) return currentFuture ? current : candidate;
  if (currentFuture) return current.start <= candidate.start ? current : candidate;
  return current.start >= candidate.start ? current : candidate;
}

export class Query {
  private readonly cache: CacheStore;
  private readonly calendars: () => CalendarConfig[];
  private readonly displayTz: () => string;

  private version = -1;
  private readonly memory = new Map<string, Occurrence[]>();

  constructor(cache: CacheStore, calendars: () => CalendarConfig[], displayTz: () => string) {
    this.cache = cache;
    this.calendars = calendars;
    this.displayTz = displayTz;
  }

  occurrences(range: TimeRange, includeHidden = false): Occurrence[] {
    this.syncVersion();
    const tz = this.displayTz();
    const result: Occurrence[] = [];
    for (const cal of this.calendars()) {
      if (cal.hidden && !includeHidden) continue;
      for (const occ of this.expandedForCalendar(cal, range, tz)) {
        if (overlaps(occ, range)) result.push(occ);
      }
    }
    result.sort(compareOccurrences);
    return result;
  }

  density(range: TimeRange): Record<string, string[]> {
    this.syncVersion();
    const tz = this.displayTz();
    const visible = this.calendars()
      .filter((cal) => !cal.hidden)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const result: Record<string, string[]> = {};
    for (const cal of visible) {
      for (const occ of this.expandedForCalendar(cal, range, tz)) {
        const start = Math.max(occ.start, range.start);
        const end = Math.min(occ.end, range.end);
        if (start >= end) continue;
        for (let day = startOfDay(start, tz); day < end; day = addDays(day, 1, tz)) {
          const key = dayKey(day, tz);
          const colors = result[key] ?? [];
          if (colors.length < MAX_DENSITY_COLORS && !colors.includes(cal.color)) colors.push(cal.color);
          result[key] = colors;
        }
      }
    }
    return result;
  }

  search(text: string, now: number, limit = 50): Occurrence[] {
    const words = normalize(text).split(/\s+/).filter((word) => word !== '');
    if (words.length === 0) return [];
    const tz = this.displayTz();
    const range = {
      start: addMonths(now, -MONTHS_SEARCH_BACK, tz),
      end: addMonths(now, MONTHS_SEARCH_FORWARD, tz),
    };
    const bySeries = new Map<string, Occurrence>();
    for (const occ of this.occurrences(range, false)) {
      const haystack = normalize(`${occ.title} ${occ.location} ${occ.description}`);
      if (!words.every((word) => haystack.includes(word))) continue;
      const series = `${occ.calendarId}|${occ.uid}`;
      bySeries.set(series, closerToNow(bySeries.get(series), occ, now));
    }
    const found = [...bySeries.values()];
    found.sort((a, b) => {
      const aFuture = a.start >= now;
      const bFuture = b.start >= now;
      if (aFuture !== bFuture) return aFuture ? -1 : 1;
      return aFuture ? a.start - b.start : b.start - a.start;
    });
    return found.slice(0, limit);
  }

  dueAlarms(from: number, to: number): DueAlarm[] {
    const tz = this.displayTz();
    const range = { start: from, end: addDays(to, DAYS_ALARM_MARGIN, tz) };
    const result: DueAlarm[] = [];
    const emitted = new Set<string>();
    for (const occ of this.occurrences(range, false)) {
      if (occ.status === 'cancelled') continue;
      for (const alarm of occ.alarms) {
        const key = `${occ.key}|${alarm.minutesBefore}`;
        if (emitted.has(key)) continue;
        const fireAt = occ.start - alarm.minutesBefore * MS_PER_MINUTE;
        if (fireAt > from && fireAt <= to) {
          emitted.add(key);
          result.push({ key, occurrence: occ, fireAt });
        }
      }
    }
    result.sort((a, b) => a.fireAt - b.fireAt || a.key.localeCompare(b.key));
    return result;
  }

  /** Vacía la memoria cuando cambia la revisión de la caché. */
  private syncVersion(): void {
    const version = this.cache.version();
    if (version === this.version) return;
    this.version = version;
    this.memory.clear();
  }

  private expandedForCalendar(cal: CalendarConfig, range: TimeRange, tz: string): Occurrence[] {
    const result: Occurrence[] = [];
    for (const res of Object.values(this.cache.get(cal.id).resources)) {
      result.push(...this.expandForResource(cal, res, range, tz));
    }
    return result;
  }

  private expandForResource(cal: CalendarConfig, res: StoredResource, range: TimeRange, tz: string): Occurrence[] {
    const rounded = roundToMonths(range, tz);
    const key = `${rounded.start}|${rounded.end}|${cal.id}|${res.href}|${res.etag}`;
    const cached = this.memory.get(key);
    if (cached !== undefined) return cached;
    const occurrences = expandResource(cal, res, rounded, tz);
    this.memory.set(key, occurrences);
    return occurrences;
  }
}
