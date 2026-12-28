// Pruebas del observador de tema: uno vigente por vista y se detiene al quitar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelThemeWatch, ensureThemeWatch } from '../src/theme-watch.ts';
import type { ThemeWatchDeps, ThemeWatchedRuntime } from '../src/theme-watch.ts';

function runtime(id: string): ThemeWatchedRuntime & { entry: { id: string } } {
  return { entry: { id }, watching: false };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function makeDeps(over: Partial<ThemeWatchDeps<object>> = {}) {
  const waits: Array<{ resolve: () => void }> = [];
  const changed: string[] = [];
  const logs: string[] = [];
  return {
    waits,
    changed,
    logs,
    deps: {
      waitForChange: () => {
        const wait = deferred();
        waits.push(wait);
        return wait.promise;
      },
      isDestroyed: () => false,
      isCurrent: () => true,
      isActive: () => true,
      onThemeChanged: (id: string) => changed.push(id),
      log: (message: string) => logs.push(message),
      ...over,
    } as ThemeWatchDeps<object>,
  };
}

test('un solo observador vigente aunque se llame dos veces', async () => {
  const view = {};
  const rt = runtime('a');
  const { deps, waits, changed } = makeDeps();
  ensureThemeWatch(rt, view, deps);
  ensureThemeWatch(rt, view, deps);
  assert.equal(waits.length, 1);
  assert.equal(rt.watching, true);

  waits[0]?.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(changed, ['a']);
  rt.stopped = true;
  await cancelThemeWatch(rt);
  assert.equal(rt.watching, false);
});

test('no lanza otro observador sobre la misma vista mientras hay uno vigente', async () => {
  const view = {};
  const first = runtime('a');
  const second = runtime('b');
  const { deps, waits } = makeDeps();
  ensureThemeWatch(first, view, deps);
  ensureThemeWatch(second, view, deps);
  assert.equal(waits.length, 1);
  assert.equal(second.watching, false);

  first.stopped = true;
  await cancelThemeWatch(first);
  ensureThemeWatch(second, view, deps);
  assert.equal(waits.length, 2);
  assert.equal(second.watching, true);
  second.stopped = true;
  await cancelThemeWatch(second);
});
