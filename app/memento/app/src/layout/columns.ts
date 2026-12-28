// Columnas de la rejilla horaria: parte los eventos que cruzan medianoche y reparte columnas.
import { addDays, zonedParts } from '@memento/core';
import type { Occurrence } from '@memento/core';
import { isAllDayBand } from './grid.ts';

export interface TimedPlacement {
  occurrence: Occurrence;
  dayIndex: number;
  top: number; // minutos de reloj desde 00:00 del día
  height: number; // duración en minutos de reloj, recortada al día (mínimo 15)
  column: number;
  columns: number;
}

interface Piece {
  occurrence: Occurrence;
  top: number;
  end: number; // minutos de reloj
}

function clockMinutes(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  return p.hour * 60 + p.minute;
}

/** Coloca los eventos con hora en los días visibles, partidos por medianoche. */
export function layoutTimed(days: number[], occurrences: Occurrence[], tz: string): TimedPlacement[] {
  const eligible = occurrences.filter((o) => !isAllDayBand(o));
  const result: TimedPlacement[] = [];

  days.forEach((day, dayIndex) => {
    const dayEnd = addDays(day, 1, tz);
    const pieces: Piece[] = [];
    for (const occ of eligible) {
      if (occ.start >= dayEnd || occ.end <= day) continue;
      const clampStart = Math.max(occ.start, day);
      const clampEnd = Math.min(occ.end, dayEnd);
      const top = clockMinutes(clampStart, tz);
      const endMin = clampEnd >= dayEnd ? 1440 : clockMinutes(clampEnd, tz);
      // Duración cero admitida (mínimo 15) sin rebasar nunca los 1440 minutos del día.
      const height = Math.min(1440 - top, Math.max(15, endMin - top));
      pieces.push({ occurrence: occ, top, end: top + height });
    }
    if (pieces.length === 0) return;

    // Componentes conexas del grafo de solape: al ordenar por inicio son contiguas.
    const order = pieces
      .map((_, i) => i)
      .sort(
        (i, j) =>
          pieces[i]!.top - pieces[j]!.top ||
          pieces[j]!.end - pieces[j]!.top - (pieces[i]!.end - pieces[i]!.top),
      );

    let start = 0;
    while (start < order.length) {
      let end = start + 1;
      let maxEnd = pieces[order[start]!]!.end;
      while (end < order.length && pieces[order[end]!]!.top < maxEnd) {
        maxEnd = Math.max(maxEnd, pieces[order[end]!]!.end);
        end++;
      }

      const colEnds: number[] = [];
      const columns = new Map<number, number>();
      for (let k = start; k < end; k++) {
        const idx = order[k]!;
        const piece = pieces[idx]!;
        let col = colEnds.findIndex((e) => e <= piece.top);
        if (col === -1) {
          col = colEnds.length;
          colEnds.push(piece.end);
        } else {
          colEnds[col] = piece.end;
        }
        columns.set(idx, col);
      }

      for (let k = start; k < end; k++) {
        const idx = order[k]!;
        const piece = pieces[idx]!;
        result.push({
          occurrence: piece.occurrence,
          dayIndex,
          top: piece.top,
          height: piece.end - piece.top,
          column: columns.get(idx) ?? 0,
          columns: colEnds.length,
        });
      }
      start = end;
    }
  });

  return result;
}
