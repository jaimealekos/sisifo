// Búsqueda en todas las apps desde un solo cuadro. Lógica pura, sin Electron.

import type { SearchResult } from './suite-contract.ts';
import { t } from './i18n/index.ts';

/** Tope de espera por app, en ms. */
export const SEARCH_TIMEOUT_MS = 5000;

/** Caracteres mínimos para lanzar una búsqueda. */
export const MIN_QUERY_LENGTH = 2;

/** Resultados máximos por app. */
export const SEARCH_LIMIT = 8;

/** App que se puede consultar: el anfitrión adapta el registro a esta forma. */
export interface SearchSource {
  id: string;
  name: string;
  ready: boolean;
  search?: (query: string, limit: number) => Promise<SearchResult[]>;
}

/** Resultado parcial de una app; `error` lleva el aviso ya traducido. */
export type SearchPart =
  | { appId: string; results: SearchResult[]; error?: undefined; cause?: undefined }
  /** `error`, para el usuario; `cause`, para el registro. */
  | { appId: string; results: []; error: string; cause: string };

let generation = 0;

async function searchOne(
  source: SearchSource & { search: NonNullable<SearchSource['search']> },
  query: string,
  limit: number,
): Promise<{ results: SearchResult[] } | { error: string; cause: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('tiempo agotado')), SEARCH_TIMEOUT_MS);
    });
    const results = await Promise.race([source.search(query, limit), timeout]);
    return { results: results.slice(0, limit) };
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    return { error: t('No se pudo buscar en {app}', { app: source.name }), cause };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Pregunta a la vez a las apps listas con búsqueda y entrega cada parte según llega.
 * Una llamada nueva descarta las respuestas pendientes de la anterior.
 */
export async function searchAll(
  modules: readonly SearchSource[],
  query: string,
  limit: number,
  onPart: (part: SearchPart) => void,
): Promise<void> {
  const current = ++generation;
  const text = query.trim();
  if (text.length < MIN_QUERY_LENGTH) return;
  const cap = Number.isFinite(limit)
    ? Math.max(1, Math.min(Math.floor(limit), SEARCH_LIMIT))
    : SEARCH_LIMIT;
  const active = modules.filter(
    (source): source is SearchSource & { search: NonNullable<SearchSource['search']> } =>
      source.ready && typeof source.search === 'function',
  );
  await Promise.all(
    active.map(async (source) => {
      const outcome = await searchOne(source, text, cap);
      if (current !== generation) return;
      if ('error' in outcome) onPart({ appId: source.id, results: [], error: outcome.error, cause: outcome.cause });
      else onPart({ appId: source.id, results: outcome.results });
    }),
  );
}
