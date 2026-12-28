// Búsqueda de notas en el vault abierto para la búsqueda de la suite: nombre y texto,
// sin tildes ni mayúsculas. El detalle es la carpeta o la línea encontrada.

import { decodeText } from '@codice/core';
import type { SearchResult } from '../suite-contract.ts';
import { isNotePath, isTodoTasksFile, noteFolder, noteName } from './note-files.ts';
import type { VaultSession } from './vault-session.ts';

function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function queryWords(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '')
    .map(fold);
}

function containsAll(haystack: string, words: readonly string[]): boolean {
  return words.every((word) => haystack.includes(word));
}

interface Scored {
  result: SearchResult;
  nameMatch: boolean;
  hits: number;
  path: string;
}

/** Busca en las notas `.md` visibles del vault; los nombres que coinciden van primero. */
export async function searchNotes(
  session: VaultSession | null,
  query: string,
  limit: number,
): Promise<SearchResult[]> {
  if (session === null || !Number.isFinite(limit) || limit <= 0) return [];
  const words = queryWords(query);
  if (words.length === 0) return [];
  const cap = Math.floor(limit);

  let files: Map<string, { size: number; mtime: number }>;
  try {
    files = await session.list();
  } catch (error) {
    console.error('No se pudieron listar las notas para buscar:', error);
    return [];
  }

  const paths = [...files.keys()].filter((path) => isNotePath(path)).sort();
  const scored: Scored[] = [];
  await Promise.all(
    paths.map(async (path) => {
      let bytes: Uint8Array;
      try {
        bytes = await session.read(path);
      } catch (error) {
        console.error(`No se pudo leer la nota «${path}» para buscar:`, error);
        return;
      }
      const text = decodeText(bytes);
      if (text === null || isTodoTasksFile(path, text)) return;

      const name = noteName(path);
      const nameMatch = containsAll(fold(name), words);
      let lineHit: string | null = null;
      let hits = 0;
      for (const line of text.split(/\r?\n/)) {
        if (!containsAll(fold(line), words)) continue;
        hits += 1;
        if (lineHit === null) lineHit = line.trim();
      }
      if (!nameMatch && lineHit === null) return;
      const detail = nameMatch ? noteFolder(path) : (lineHit ?? '');
      scored.push({
        result: { id: path, title: name, detail },
        nameMatch,
        hits,
        path,
      });
    }),
  );

  scored.sort((a, b) => {
    if (a.nameMatch !== b.nameMatch) return a.nameMatch ? -1 : 1;
    if (a.hits !== b.hits) return b.hits - a.hits;
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
  return scored.slice(0, cap).map((item) => item.result);
}
