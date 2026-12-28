// Búsqueda en el vault: nombres y texto de las notas.
// Pura: recibe los ficheros ya listados y no toca el host.

import { locale } from '../i18n/index.ts';

export interface SearchHit {
  /** Línea del fichero (0-based). */
  line: number;
  preview: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchResult {
  path: string;
  /** Tramo del nombre visible (sin `.md`) que coincide, o null si solo coincide el texto. */
  nameMatch: { start: number; end: number } | null;
  /** Coincidencias en el texto, en orden de línea; máximo 5 por fichero. */
  hits: SearchHit[];
}

export type SearchSort = 'relevance' | 'name' | 'mtime';

export interface SearchOptions {
  /** «Distinguir mayúsculas»; los acentos se ignoran siempre. Por defecto false. */
  caseSensitive: boolean;
  /** Por defecto 'relevance'. */
  sort: SearchSort;
}

interface SearchFile {
  path: string;
  text: string;
  mtime: number;
}

/** Máximo de coincidencias de texto por fichero. */
const MAX_HITS_PER_FILE = 5;
/** Máximo de coincidencias de texto en total. */
const MAX_TOTAL_HITS = 200;

/** Sin acentos (y sin distinguir mayúsculas si `caseSensitive` es false). */
function fold(text: string, caseSensitive: boolean): string {
  const stripped = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return caseSensitive ? stripped : stripped.toLowerCase();
}

/** Palabras de la consulta, sin vacíos. */
function queryWords(query: string): string[] {
  return query.split(/\s+/).filter((word) => word.length > 0);
}

function visibleName(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.replace(/\.md$/i, '');
}

/** Todas las palabras presentes en `haystack`; devuelve el tramo que las cubre. */
function allWordsIn(haystack: string, words: string[]): { start: number; end: number } | null {
  let start = Number.POSITIVE_INFINITY;
  let end = -1;
  for (const word of words) {
    const at = haystack.indexOf(word);
    if (at === -1) return null;
    if (at < start) start = at;
    if (at + word.length > end) end = at + word.length;
  }
  return { start, end };
}

/**
 * Busca `query` en el texto y en el nombre de cada fichero (varias palabras = todas en la misma
 * línea, o todas en el nombre).
 * Relevancia: primero los que coinciden en el nombre, después por número de aciertos; empates por nombre.
 * Máximo 200 aciertos de texto en total.
 */
export function searchVault(
  files: Iterable<SearchFile>,
  query: string,
  options: SearchOptions,
): SearchResult[] {
  const words = queryWords(query).map((word) => fold(word, options.caseSensitive));
  if (words.length === 0) return [];

  const results: SearchResult[] = [];
  let totalHits = 0;

  for (const file of files) {
    const name = visibleName(file.path);
    const nameMatch = allWordsIn(fold(name, options.caseSensitive), words);

    const hits: SearchHit[] = [];
    if (totalHits < MAX_TOTAL_HITS) {
      const lines = file.text.split('\n');
      for (let line = 0; line < lines.length && hits.length < MAX_HITS_PER_FILE; line += 1) {
        const raw = lines[line]!;
        const span = allWordsIn(fold(raw, options.caseSensitive), words);
        if (span === null) continue;
        hits.push({ line, preview: raw, matchStart: span.start, matchEnd: span.end });
        totalHits += 1;
        if (totalHits >= MAX_TOTAL_HITS) break;
      }
    }

    if (nameMatch === null && hits.length === 0) continue;
    results.push({ path: file.path, nameMatch, hits });
  }

  sortResults(results, files, options.sort, options.caseSensitive);
  return results;
}

function sortResults(
  results: SearchResult[],
  files: Iterable<SearchFile>,
  sort: SearchSort,
  caseSensitive: boolean,
): void {
  if (sort === 'relevance') {
    results.sort((a, b) => {
      const nameA = a.nameMatch === null ? 1 : 0;
      const nameB = b.nameMatch === null ? 1 : 0;
      if (nameA !== nameB) return nameA - nameB;
      if (a.hits.length !== b.hits.length) return b.hits.length - a.hits.length;
      return compareNames(a.path, b.path, caseSensitive);
    });
    return;
  }
  if (sort === 'name') {
    results.sort((a, b) => compareNames(a.path, b.path, caseSensitive));
    return;
  }
  const mtimes = new Map<string, number>();
  for (const file of files) mtimes.set(file.path, file.mtime);
  results.sort((a, b) => {
    const diff = (mtimes.get(b.path) ?? 0) - (mtimes.get(a.path) ?? 0);
    return diff !== 0 ? diff : compareNames(a.path, b.path, caseSensitive);
  });
}

function compareNames(a: string, b: string, caseSensitive: boolean): number {
  if (caseSensitive) return a < b ? -1 : a > b ? 1 : 0;
  return new Intl.Collator(locale(), { sensitivity: 'base', numeric: true }).compare(a, b);
}
