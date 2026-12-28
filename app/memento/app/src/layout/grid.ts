// Rangos de cada vista, rejilla del mes y agrupación por días. Cálculos puros con zona IANA.
import {
  addDays,
  addMonths,
  dayKey,
  isoWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
  zonedParts,
} from '@memento/core';
import type { Occurrence, TimeRange } from '@memento/core';

export type ViewKind = 'month' | 'week' | 'day' | 'agenda';

export interface MonthCell {
  day: number; // medianoche del día
  key: string;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
}

/** Rango visible de cada vista alrededor de la fecha de referencia `anchor`. */
export function viewRange(view: ViewKind, anchor: number, tz: string): TimeRange {
  switch (view) {
    case 'month': {
      // Lunes de la semana del día 1 y 6 semanas completas.
      const start = startOfWeek(startOfMonth(anchor, tz), tz);
      return { start, end: addDays(start, 42, tz) };
    }
    case 'week': {
      const start = startOfWeek(anchor, tz);
      return { start, end: addDays(start, 7, tz) };
    }
    case 'day': {
      const start = startOfDay(anchor, tz);
      return { start, end: addDays(start, 1, tz) };
    }
    case 'agenda': {
      const start = startOfDay(anchor, tz);
      return { start, end: addDays(start, 30, tz) };
    }
  }
}

/** Desplaza el ancla ±1 mes/semana/día/30 días según la vista. */
export function stepAnchor(view: ViewKind, anchor: number, delta: number, tz: string): number {
  switch (view) {
    case 'month':
      return addMonths(anchor, delta, tz);
    case 'week':
      return addDays(anchor, delta * 7, tz);
    case 'day':
      return addDays(anchor, delta, tz);
    case 'agenda':
      return addDays(anchor, delta * 30, tz);
  }
}

/** Rejilla fija de 6 semanas × 7 días del mes de `anchor`. */
export function monthMatrix(
  anchor: number,
  now: number,
  tz: string,
): { weeks: Array<{ isoWeek: number; days: MonthCell[] }> } {
  const start = viewRange('month', anchor, tz).start;
  const anchorParts = zonedParts(anchor, tz);
  const todayKey = dayKey(now, tz);
  const weeks: Array<{ isoWeek: number; days: MonthCell[] }> = [];
  for (let w = 0; w < 6; w++) {
    const weekStart = addDays(start, w * 7, tz);
    const days: MonthCell[] = [];
    for (let d = 0; d < 7; d++) {
      const day = addDays(weekStart, d, tz);
      const parts = zonedParts(day, tz);
      const key = dayKey(day, tz);
      days.push({
        day,
        key,
        inMonth: parts.year === anchorParts.year && parts.month === anchorParts.month,
        isToday: key === todayKey,
        isWeekend: parts.weekday >= 6,
      });
    }
    weeks.push({ isoWeek: isoWeek(weekStart, tz), days });
  }
  return { weeks };
}

/** Un evento todo el día, o con hora que abarca al menos dos días naturales. */
export function isMultiDayOrAllDay(o: Occurrence, tz: string): boolean {
  if (o.allDay) return true;
  const lastMs = o.end - 1; // fin exclusivo: el último instante ocupado
  if (lastMs < o.start) return false;
  return dayKey(o.start, tz) !== dayKey(lastMs, tz);
}

/** Evento de la franja de todo el día en semana/día: todo el día, o con hora y duración ≥ 24 h. */
export function isAllDayBand(o: Occurrence): boolean {
  return o.allDay || o.end - o.start >= 24 * 60 * 60 * 1000;
}

/** Agrupa por día para la agenda: días sin eventos omitidos, multi-día en cada día. */
export function groupByDay(
  occurrences: Occurrence[],
  range: TimeRange,
  tz: string,
): Array<{ key: string; day: number; items: Occurrence[] }> {
  const groups: Array<{ key: string; day: number; items: Occurrence[] }> = [];
  for (let day = startOfDay(range.start, tz); day < range.end; day = addDays(day, 1, tz)) {
    const dayEnd = addDays(day, 1, tz);
    const items = occurrences.filter((o) => o.start < dayEnd && o.end > day);
    if (items.length === 0) continue;
    groups.push({ key: dayKey(day, tz), day, items });
  }
  return groups;
}
