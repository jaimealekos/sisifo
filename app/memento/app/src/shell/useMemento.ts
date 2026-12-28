// Estado global del renderer: snapshot, ocurrencias del rango visible y densidad del
// mini-mes. Descarta respuestas fuera de orden.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSnapshot, Occurrence } from '@memento/core';
import type { MementoApi } from '../platform.ts';
import { viewRange, type ViewKind } from '../layout/index.ts';
import { errorMessage } from './messages.ts';

declare global {
  // `window.memento` lo inyecta el preload (app/src/platform.ts).
  interface Window {
    memento: MementoApi;
  }
}

export interface MementoState {
  snapshot: AppSnapshot | null;
  setSnapshot: (update: (current: AppSnapshot | null) => AppSnapshot | null) => void;
  occurrences: Occurrence[];
  density: Record<string, string[]>;
  refresh: () => void;
}

/** Snapshot, ocurrencias del rango visible y densidad del mini-mes. */
export function useMemento(
  api: MementoApi,
  view: ViewKind,
  anchor: number,
  miniAnchor: number,
  tz: string,
  onError: (message: string) => void,
): MementoState {
  const [snapshot, setSnapshotState] = useState<AppSnapshot | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [density, setDensity] = useState<Record<string, string[]>>({});
  const [revision, setRevision] = useState(0);
  const occurrenceRequest = useRef(0);
  const densityRequest = useRef(0);

  const setSnapshot = useCallback((update: (current: AppSnapshot | null) => AppSnapshot | null) => {
    setSnapshotState(update);
  }, []);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    const off = api.onSnapshot((next) => {
      if (alive) setSnapshotState(next);
    });
    api.getSnapshot().then(
      (first) => {
        if (alive) setSnapshotState(first);
      },
      (cause: unknown) => onError(errorMessage(cause)),
    );
    return () => {
      alive = false;
      off();
    };
  }, [api, onError]);

  useEffect(() => {
    if (snapshot === null) return;
    const range = viewRange(view, anchor, tz);
    const id = (occurrenceRequest.current += 1);
    api.getOccurrences(range).then(
      (list) => {
        if (id === occurrenceRequest.current) setOccurrences(list);
      },
      (cause: unknown) => {
        if (id === occurrenceRequest.current) onError(errorMessage(cause));
      },
    );
  }, [api, view, anchor, tz, snapshot, revision, onError]);

  useEffect(() => {
    if (snapshot === null) return;
    const range = viewRange('month', miniAnchor, tz);
    const id = (densityRequest.current += 1);
    api.getMonthDensity(range).then(
      (map) => {
        if (id === densityRequest.current) setDensity(map);
      },
      (cause: unknown) => {
        if (id === densityRequest.current) onError(errorMessage(cause));
      },
    );
  }, [api, miniAnchor, tz, snapshot, revision, onError]);

  return { snapshot, setSnapshot, occurrences, density, refresh };
}
