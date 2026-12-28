// Pruebas del estado de la búsqueda: espera, mínimo, secuencia y apps pendientes.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { SearchPart } from '../../src/suite-preload.ts';
import { useSearch, type SearchClock } from '../src/use-search.ts';

afterEach(cleanup);

interface FakeClock {
  clock: SearchClock;
  advance(ms: number): void;
}

function makeClock(): FakeClock {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    clock: {
      setTimeout(callback, ms) {
        const id = nextId;
        nextId += 1;
        timers.set(id, { at: now + ms, callback });
        return id;
      },
      clearTimeout(handle) {
        timers.delete(handle as number);
      },
    },
    advance(ms) {
      now += ms;
      let due = [...timers.entries()].filter(([, timer]) => timer.at <= now).sort((a, b) => a[1].at - b[1].at);
      while (due.length > 0) {
        for (const [id, timer] of due) {
          if (!timers.has(id)) continue;
          timers.delete(id);
          timer.callback();
        }
        due = [...timers.entries()].filter(([, timer]) => timer.at <= now).sort((a, b) => a[1].at - b[1].at);
      }
    },
  };
}

interface SearchCall {
  seq: number;
  query: string;
  resolve: (ids: string[]) => void;
  reject: (reason: unknown) => void;
}

function makeSearchBridge() {
  let listener: ((part: SearchPart) => void) | null = null;
  const calls: SearchCall[] = [];
  return {
    calls,
    emit(part: SearchPart) {
      listener?.(part);
    },
    bridge: {
      search: (seq: number, query: string) =>
        new Promise<string[]>((resolve, reject) => {
          calls.push({ seq, query, resolve, reject });
        }),
      onSearchPart: (callback: (part: SearchPart) => void) => {
        listener = callback;
        return () => {
          if (listener === callback) listener = null;
        };
      },
    },
  };
}

test('useSearch: espera 150 ms tras la última tecla y no busca con menos de dos caracteres', () => {
  const { clock, advance } = makeClock();
  const { bridge, calls } = makeSearchBridge();
  const { result } = renderHook(() => useSearch({ bridge, clock }));

  act(() => result.current.setQuery('a'));
  act(() => advance(300));
  assert.equal(calls.length, 0);
  assert.equal(result.current.status, 'idle');

  act(() => result.current.setQuery('re'));
  act(() => advance(100));
  assert.equal(calls.length, 0);
  act(() => result.current.setQuery('reu'));
  act(() => advance(100));
  assert.equal(calls.length, 0);
  act(() => advance(50));
  assert.deepEqual(
    calls.map((call) => ({ seq: call.seq, query: call.query })),
    [{ seq: 1, query: 'reu' }],
  );
  assert.equal(result.current.status, 'searching');
});

test('useSearch: sabe qué apps faltan y recoge las partes de su secuencia', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeSearchBridge();
  const { result } = renderHook(() => useSearch({ bridge, clock }));

  act(() => result.current.setQuery('reunion'));
  act(() => advance(150));
  const call = calls[0]!;
  await act(async () => {
    call.resolve(['memento', 'codice']);
    await Promise.resolve();
  });
  assert.deepEqual(result.current.pending, ['memento', 'codice']);
  assert.equal(result.current.status, 'searching');

  act(() => {
    emit({
      seq: call.seq,
      appId: 'memento',
      results: [{ id: 'e1', title: 'Reunión', detail: 'Hoy' }],
      failed: false,
    });
  });
  assert.deepEqual(result.current.pending, ['codice']);
  assert.equal(result.current.results.memento?.[0]?.title, 'Reunión');

  act(() => {
    emit({ seq: call.seq, appId: 'codice', results: [], failed: true });
  });
  assert.deepEqual(result.current.pending, []);
  assert.equal(result.current.failed.codice, true);
  assert.equal(result.current.status, 'done');
});

test('useSearch: una parte de otra secuencia se descarta', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeSearchBridge();
  const { result } = renderHook(() => useSearch({ bridge, clock }));

  act(() => result.current.setQuery('reunion'));
  act(() => advance(150));
  const first = calls[0]!;
  await act(async () => {
    first.resolve(['memento']);
    await Promise.resolve();
  });
  act(() => {
    emit({ seq: first.seq, appId: 'memento', results: [{ id: 'viejo', title: 'Viejo', detail: '' }], failed: false });
  });
  assert.equal(result.current.results.memento?.[0]?.id, 'viejo');

  act(() => result.current.setQuery('nueva'));
  act(() => advance(150));
  const second = calls[1]!;
  assert.equal(second.seq, first.seq + 1);

  // Llega tarde una parte vieja: no debe pisar ni pintarse en la consulta nueva.
  act(() => {
    emit({ seq: first.seq, appId: 'memento', results: [{ id: 'viejo2', title: 'Viejo 2', detail: '' }], failed: false });
  });
  assert.deepEqual(result.current.results, {});

  await act(async () => {
    second.resolve(['memento']);
    await Promise.resolve();
  });
  act(() => {
    emit({ seq: second.seq, appId: 'memento', results: [{ id: 'nuevo', title: 'Nuevo', detail: '' }], failed: false });
  });
  assert.equal(result.current.results.memento?.[0]?.id, 'nuevo');
});

test('useSearch: vaciar la consulta invalida respuestas en vuelo', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeSearchBridge();
  const { result } = renderHook(() => useSearch({ bridge, clock }));

  act(() => result.current.setQuery('reunion'));
  act(() => advance(150));
  const call = calls[0]!;
  act(() => result.current.setQuery(''));
  act(() => {
    emit({ seq: call.seq, appId: 'memento', results: [{ id: 'x', title: 'X', detail: '' }], failed: false });
  });
  assert.deepEqual(result.current.results, {});
  assert.equal(result.current.status, 'idle');
});
