// Carriles de la rejilla del mes: colocación voraz por semanas y desbordamiento «+N más».
import { startOfDay } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { isMultiDayOrAllDay } from './grid.ts';
import type { MonthCell } from './grid.ts';

export interface LanePlacement {
  occurrence: Occurrence;
  week: number; // índice 0..5
  col: number; // columna 0..6
  span: number; // nº de días que ocupa en esa semana (1..7)
  lane: number; // fila dentro de la semana (0 = arriba)
  continuesBefore: boolean;
  continuesAfter: boolean;
}
export interface MonthLayout {
  placements: LanePlacement[];
  hidden: Record<string, number>; // dayKey → nº de eventos que no caben
}

interface Candidate {
  occurrence: Occurrence;
  firstDay: number; // medianoche del primer día ocupado
  lastDay: number; // medianoche del último día ocupado (fin exclusivo recortado)
}

interface Assignment {
  candidate: Candidate;
  cols: number[];
  lane: number;
}

function boundsOf(o: Occurrence, tz: string): { firstDay: number; lastDay: number } {
  const firstDay = startOfDay(o.start, tz);
  const lastMs = o.end - 1; // fin exclusivo
  const lastBase = lastMs < o.start ? o.start : lastMs;
  return { firstDay, lastDay: startOfDay(lastBase, tz) };
}

/**
 * Reordena los eventos con hora de un solo día de una columna que desborda para que
 * los prioritarios ocupen los carriles visibles (< threshold). Cada uno ocupa una sola
 * columna, así que reasignarlos dentro de sus propios carriles no rompe a los demás.
 */
function prioritizeColumn(
  column: Assignment[],
  threshold: number,
  tz: string,
  isPriority: (o: Occurrence) => boolean,
): void {
  const group = column.filter((item) => !isMultiDayOrAllDay(item.candidate.occurrence, tz));
  if (group.length === 0) return;
  const lanes = group.map((item) => item.lane).sort((a, b) => a - b);
  const visible = lanes.filter((lane) => lane < threshold);
  if (visible.length === 0) return; // sin hueco visible que reordenar
  const byStart = (a: Assignment, b: Assignment) => a.candidate.occurrence.start - b.candidate.occurrence.start;
  // Primero los prioritarios (cronológico), luego el resto (cronológico).
  const ranked = group
    .map((item) => ({ item, priority: isPriority(item.candidate.occurrence) ? 0 : 1 }))
    .sort((a, b) => a.priority - b.priority || byStart(a.item, b.item))
    .map((entry) => entry.item);
  const chosen = ranked.slice(0, visible.length).sort(byStart);
  const unchosen = ranked.slice(visible.length).sort(byStart);
  // Los elegidos llenan los carriles visibles en orden cronológico; los demás, los restantes.
  chosen.forEach((item, index) => {
    item.lane = visible[index]!;
  });
  const remaining = lanes.filter((lane) => !visible.includes(lane));
  unchosen.forEach((item, index) => {
    item.lane = remaining[index]!;
  });
}

/** Coloca los eventos en la rejilla del mes y cuenta los que no caben por día. */
export function layoutMonth(
  weeks: MonthCell[][],
  occurrences: Occurrence[],
  maxLanes: number,
  tz: string,
  isPriority?: (o: Occurrence) => boolean,
): MonthLayout {
  const candidates: Candidate[] = occurrences.map((occurrence) => ({
    occurrence,
    ...boundsOf(occurrence, tz),
  }));

  // Multi-día/día entero primero (inicio, luego más largo); después los de hora (inicio).
  candidates.sort((a, b) => {
    const am = isMultiDayOrAllDay(a.occurrence, tz) ? 0 : 1;
    const bm = isMultiDayOrAllDay(b.occurrence, tz) ? 0 : 1;
    if (am !== bm) return am - bm;
    if (a.occurrence.start !== b.occurrence.start) return a.occurrence.start - b.occurrence.start;
    return b.occurrence.end - b.occurrence.start - (a.occurrence.end - a.occurrence.start);
  });

  const threshold = maxLanes - 1;
  const hidden: Record<string, number> = {};
  const placements: LanePlacement[] = [];

  for (let w = 0; w < weeks.length; w++) {
    const week = weeks[w] ?? [];
    const first = week[0];
    const last = week[week.length - 1];
    if (first === undefined || last === undefined) continue;
    const weekStart = first.day;
    const weekEnd = last.day;

    const occupied: Array<Set<number>> = Array.from({ length: 7 }, () => new Set<number>());
    const assignments: Assignment[] = [];
    for (const candidate of candidates) {
      const cols: number[] = [];
      week.forEach((cell, idx) => {
        if (cell.day >= candidate.firstDay && cell.day <= candidate.lastDay) cols.push(idx);
      });
      if (cols.length === 0) continue;
      let lane = 0;
      while (cols.some((c) => occupied[c]?.has(lane) === true)) lane++;
      for (const c of cols) occupied[c]?.add(lane);
      assignments.push({ candidate, cols, lane });
    }

    // Total por columna para decidir el desbordamiento y qué eventos se ocultan.
    const perCol: Assignment[][] = Array.from({ length: 7 }, () => []);
    for (const item of assignments) {
      for (const c of item.cols) perCol[c]?.push(item);
    }
    const overflowing: boolean[] = perCol.map((list) => list.length > maxLanes);
    if (isPriority !== undefined) {
      for (let c = 0; c < 7; c++) {
        if (!overflowing[c]) continue;
        prioritizeColumn(perCol[c] ?? [], threshold, tz, isPriority);
      }
    }
    for (let c = 0; c < 7; c++) {
      if (!overflowing[c]) continue;
      const key = week[c]?.key;
      if (key === undefined) continue;
      let count = 0;
      for (const item of perCol[c] ?? []) {
        if (item.lane >= threshold) count++;
      }
      if (count > 0) hidden[key] = (hidden[key] ?? 0) + count;
    }

    // Tramo de días visibles consecutivos: un desbordamiento puntual no borra el evento
    // en los días donde sí cabe. `continues*` sigue el tramo, no el candidato completo.
    for (const item of assignments) {
      const lastIndex = item.cols.length - 1;
      for (let start = 0; start <= lastIndex; start++) {
        let end = start;
        while (end <= lastIndex && (!overflowing[item.cols[end]!] || item.lane < threshold)) end++;
        if (end === start) continue;
        const firstCol = item.cols[start]!;
        const lastCol = item.cols[end - 1]!;
        placements.push({
          occurrence: item.candidate.occurrence,
          week: w,
          col: firstCol,
          span: end - start,
          lane: item.lane,
          continuesBefore: item.candidate.firstDay < weekStart || item.cols[0]! < firstCol,
          continuesAfter: item.candidate.lastDay > weekEnd || lastCol < item.cols[lastIndex]!,
        });
        start = end - 1;
      }
    }
  }

  placements.sort((a, b) => a.week - b.week || a.lane - b.lane || a.col - b.col);
  return { placements, hidden };
}
