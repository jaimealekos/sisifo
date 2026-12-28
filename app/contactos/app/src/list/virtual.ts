// Ventana virtual de la lista y navegación por teclado (sin React).
import type { ContactEntry } from './grouping.ts';

export const ROW_HEIGHT = 56;
export const LETTER_HEIGHT = 28;
/** Margen de filas extra por encima y por debajo de la ventana visible. */
export const OVERSCAN = ROW_HEIGHT * 2;

export interface LetterRow {
  kind: 'letter';
  letter: string;
  top: number;
  height: number;
}

export interface EntryRow {
  kind: 'contact';
  entry: ContactEntry;
  contactIndex: number;
  top: number;
  height: number;
}

export type FlatRow = LetterRow | EntryRow;

export interface FlatLayout {
  rows: FlatRow[];
  totalHeight: number;
}

export function layoutEntries(entries: readonly ContactEntry[]): FlatLayout {
  const rows: FlatRow[] = [];
  let top = 0;
  let previousLetter = '';
  entries.forEach((entry, contactIndex) => {
    if (entry.letter !== previousLetter) {
      rows.push({ kind: 'letter', letter: entry.letter, top, height: LETTER_HEIGHT });
      top += LETTER_HEIGHT;
      previousLetter = entry.letter;
    }
    rows.push({ kind: 'contact', entry, contactIndex, top, height: ROW_HEIGHT });
    top += ROW_HEIGHT;
  });
  return { rows, totalHeight: top };
}

export function visibleRows(
  layout: FlatLayout,
  scrollTop: number,
  viewportHeight: number,
  overscan = OVERSCAN,
): FlatRow[] {
  const from = scrollTop - overscan;
  const to = scrollTop + viewportHeight + overscan;
  return layout.rows.filter((row) => row.top + row.height >= from && row.top <= to);
}

export function moveSelection(
  entries: readonly ContactEntry[],
  currentKey: string | null,
  delta: number,
): string | null {
  if (entries.length === 0) return null;
  const index = currentKey === null ? -1 : entries.findIndex((entry) => entry.key === currentKey);
  if (index === -1) return delta >= 0 ? entries[0]!.key : entries[entries.length - 1]!.key;
  const next = Math.max(0, Math.min(entries.length - 1, index + delta));
  return entries[next]!.key;
}

export function edgeSelection(entries: readonly ContactEntry[], edge: 'first' | 'last'): string | null {
  if (entries.length === 0) return null;
  return edge === 'first' ? entries[0]!.key : entries[entries.length - 1]!.key;
}

function foldLetter(letter: string): string {
  const first = Array.from(letter.trim())[0];
  if (first === undefined) return '';
  return first.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

/** Busca hacia delante (con vuelta) el primer contacto cuya letra sea `letter`. */
export function selectByLetter(
  entries: readonly ContactEntry[],
  currentKey: string | null,
  letter: string,
): string | null {
  if (entries.length === 0) return null;
  const target = foldLetter(letter);
  if (target === '') return null;
  const current = currentKey === null ? -1 : entries.findIndex((entry) => entry.key === currentKey);
  for (let step = 1; step <= entries.length; step += 1) {
    const entry = entries[(current + step + entries.length) % entries.length]!;
    if (entry.letter === target) return entry.key;
  }
  return null;
}

/** Nuevo scrollTop para que la fila del contacto `contactIndex` quede a la vista. */
export function revealContact(
  layout: FlatLayout,
  contactIndex: number,
  scrollTop: number,
  viewportHeight: number,
): number {
  const row = layout.rows.find((candidate) => candidate.kind === 'contact' && candidate.contactIndex === contactIndex);
  if (row === undefined) return scrollTop;
  if (row.top < scrollTop) return row.top;
  if (row.top + row.height > scrollTop + viewportHeight) return row.top + row.height - viewportHeight;
  return scrollTop;
}
