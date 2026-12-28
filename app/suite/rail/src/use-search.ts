// Estado de la consulta de «Buscar en todo»: espera de 150 ms, mínimo de dos caracteres,
// secuencia creciente y descarte de partes de otra consulta.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SearchPart, SisifoBridge } from '../../src/suite-preload.ts';
import type { SearchResult } from '../../src/suite-contract.ts';

/** Espera tras la última tecla antes de preguntar a las apps. */
export const SEARCH_DEBOUNCE_MS = 150;

/** Caracteres mínimos para lanzar una búsqueda. */
export const SEARCH_MIN_LENGTH = 2;

/** Temporizadores inyectables para las pruebas. */
export interface SearchClock {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const SYSTEM_SEARCH_CLOCK: SearchClock = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type SearchStatus = 'idle' | 'debouncing' | 'searching' | 'done' | 'error';

export interface SearchState {
  query: string;
  status: SearchStatus;
  /** Resultados recibidos por app para la consulta en curso (sin ordenar aquí). */
  results: Readonly<Record<string, SearchResult[]>>;
  /** Apps que fallaron o se pasaron de tiempo para la consulta en curso. */
  failed: Readonly<Record<string, boolean>>;
  /** Apps consultadas que aún no han contestado. */
  pending: readonly string[];
  seq: number | null;
}

export interface UseSearchOptions {
  bridge: Pick<SisifoBridge, 'search' | 'onSearchPart'>;
  clock?: SearchClock;
}

export interface SearchController extends SearchState {
  setQuery(query: string): void;
}

export function useSearch({ bridge, clock = SYSTEM_SEARCH_CLOCK }: UseSearchOptions): SearchController {
  const [query, setQueryState] = useState('');
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [results, setResults] = useState<Record<string, SearchResult[]>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<string[]>([]);
  const [seq, setSeq] = useState<number | null>(null);

  const seqRef = useRef(0);
  const activeSeqRef = useRef<number | null>(null);
  const answeredRef = useRef<Set<string>>(new Set());
  const idsResolvedRef = useRef(false);
  const timerRef = useRef<unknown>(null);

  const cancelTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clock.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [clock]);

  const invalidate = useCallback(() => {
    activeSeqRef.current = null;
    answeredRef.current = new Set();
    idsResolvedRef.current = false;
    setSeq(null);
    setResults({});
    setFailed({});
    setPending([]);
  }, []);

  useEffect(() => {
    const off = bridge.onSearchPart((part: SearchPart) => {
      if (activeSeqRef.current === null || part.seq !== activeSeqRef.current) return;
      answeredRef.current.add(part.appId);
      setResults((current) => ({ ...current, [part.appId]: part.results }));
      setFailed((current) => ({ ...current, [part.appId]: part.failed }));
      setPending((current) => current.filter((id) => id !== part.appId));
    });
    return off;
  }, [bridge]);

  useEffect(() => {
    if (status !== 'searching' || !idsResolvedRef.current || activeSeqRef.current === null) return;
    if (pending.length === 0) setStatus('done');
  }, [status, pending]);

  const launch = useCallback(
    (text: string) => {
      const nextSeq = seqRef.current + 1;
      seqRef.current = nextSeq;
      activeSeqRef.current = nextSeq;
      answeredRef.current = new Set();
      idsResolvedRef.current = false;
      setSeq(nextSeq);
      setResults({});
      setFailed({});
      setPending([]);
      setStatus('searching');
      void bridge
        .search(nextSeq, text)
        .then((ids) => {
          if (activeSeqRef.current !== nextSeq) return;
          idsResolvedRef.current = true;
          const missing = ids.filter((id) => !answeredRef.current.has(id));
          setPending(missing);
          if (missing.length === 0) setStatus('done');
        })
        .catch((error: unknown) => {
          if (activeSeqRef.current !== nextSeq) return;
          idsResolvedRef.current = true;
          console.error('No se pudo buscar en las apps:', error);
          setStatus('error');
        });
    },
    [bridge],
  );

  const setQuery = useCallback(
    (next: string) => {
      setQueryState(next);
      cancelTimer();
      invalidate();
      const text = next.trim();
      if (text.length < SEARCH_MIN_LENGTH) {
        setStatus('idle');
        return;
      }
      setStatus('debouncing');
      timerRef.current = clock.setTimeout(() => {
        timerRef.current = null;
        launch(text);
      }, SEARCH_DEBOUNCE_MS);
    },
    [cancelTimer, clock, invalidate, launch],
  );

  useEffect(() => cancelTimer, [cancelTimer]);

  return { query, setQuery, status, results, failed, pending, seq };
}
