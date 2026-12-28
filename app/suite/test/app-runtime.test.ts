// Pruebas del orquestador de apps: cola por app, quitar/poner en caliente, reintentos y cierre.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAppRuntimeManager } from '../src/app-runtime.ts';
import type { AppRuntime, AppRuntimeDeps, StartOutcome } from '../src/app-runtime.ts';
import type { AppEntry } from '../src/registry.ts';
import type { AppModule } from '../src/suite-contract.ts';

function fakeModule(id: string): AppModule {
  return {
    id,
    schemes: [],
    trayEntries: [],
    workFolders: async () => [],
    start: async () => {},
    command: () => {},
    windowFocused: () => {},
    maximizedChanged: () => {},
    beforeQuit: async () => {},
    stop: async () => {},
  };
}

function fakeEntry(id: string): AppEntry {
  return {
    id,
    name: id,
    icon: 'square',
    role: 'Prueba',
    titlebarHeight: 48,
    dataDirName: id,
    repo: id,
    rendererDir: 'renderer',
    preload: 'preload.cjs',
    create: () => fakeModule(id),
  };
}

interface FakeTimer {
  callback: () => void;
  ms: number;
  cleared: boolean;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHarness() {
  const runtimes = new Map<string, AppRuntime>();
  const modules = new Map<string, AppModule>();
  const entries = new Map<string, AppEntry>();
  const calls = {
    start: [] as string[],
    stop: [] as string[],
    clear: [] as string[],
    ready: [] as string[],
    afterLaunch: [] as string[],
    activate: [] as string[],
    shutdown: [] as Array<{ ids: string[]; capMs: number }>,
    logs: [] as string[],
    notify: 0,
  };
  let now = 0;
  let active: string | null = null;
  let missing: (runtime: AppRuntime) => Promise<string[]> = async () => [];
  let start: (runtime: AppRuntime) => Promise<StartOutcome> = async () => ({ state: 'ready' });
  let stop: (module: AppModule) => Promise<void> = async () => {};
  let shutdownModules: (modules: readonly AppModule[], capMs: number) => Promise<void> = async () => {};
  const timers: FakeTimer[] = [];

  const deps: AppRuntimeDeps = {
    runtimes,
    modules,
    findEntry: (id) => entries.get(id),
    log: (message) => calls.logs.push(message),
    now: () => now,
    retryReference: () => 0,
    isQuitting: () => false,
    startApp: async (runtime) => {
      calls.start.push(runtime.entry.id);
      return start(runtime);
    },
    stopModule: async (module) => {
      calls.stop.push(module.id);
      await stop(module);
    },
    shutdownModules: async (current, capMs) => {
      calls.shutdown.push({ ids: current.map((module) => module.id), capMs });
      await shutdownModules(current, capMs);
      return true;
    },
    clearView: async (id) => {
      calls.clear.push(id);
    },
    missingWorkFolders: (runtime) => missing(runtime),
    notify: () => {
      calls.notify += 1;
    },
    isActive: (id) => active === id,
    activate: (id) => calls.activate.push(id),
    afterLaunch: (id) => calls.afterLaunch.push(id),
    onReady: (runtime) => calls.ready.push(runtime.entry.id),
    onAppAdded: () => {},
    onAppRemoved: () => {},
    setTimer: (callback, ms) => {
      const timer: FakeTimer = { callback, ms, cleared: false };
      timers.push(timer);
      return timer as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (handle) => {
      (handle as unknown as FakeTimer).cleared = true;
    },
  };
  const manager = createAppRuntimeManager(deps);

  return {
    manager,
    runtimes,
    modules,
    calls,
    timers,
    addEntry(id: string) {
      entries.set(id, fakeEntry(id));
    },
    setActive(id: string | null) {
      active = id;
    },
    setNow(value: number) {
      now = value;
    },
    advanceNow(ms: number) {
      now += ms;
    },
    setMissing(fn: (runtime: AppRuntime) => Promise<string[]>) {
      missing = fn;
    },
    setStart(fn: (runtime: AppRuntime) => Promise<StartOutcome>) {
      start = fn;
    },
    setStop(fn: (module: AppModule) => Promise<void>) {
      stop = fn;
    },
    fireTimers() {
      for (const timer of timers) {
        if (!timer.cleared) {
          timer.cleared = true;
          timer.callback();
        }
      }
    },
  };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('poner una app avisa al rail y la activa si estaba pulsada', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  harness.setActive('a');
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await harness.manager.idle();

  const runtime = harness.runtimes.get('a');
  assert.ok(runtime !== undefined);
  assert.equal(runtime.state, 'ready');
  assert.deepEqual(harness.calls.start, ['a']);
  assert.deepEqual(harness.calls.ready, ['a']);
  assert.deepEqual(harness.calls.activate, ['a']);
  assert.ok(harness.calls.notify > 0);
});

test('quitar durante la comprobación de carpetas no llega a start', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  const checkStarted = deferred<void>();
  const checkResult = deferred<string[]>();
  harness.setMissing(async () => {
    checkStarted.resolve();
    return checkResult.promise;
  });
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await checkStarted.promise;
  harness.manager.requestEnabled('a', false);
  checkResult.resolve([]);
  await harness.manager.idle();

  assert.deepEqual(harness.calls.start, []);
  assert.deepEqual(harness.calls.stop, ['a']);
  assert.equal(harness.runtimes.has('a'), false);
  assert.deepEqual(harness.calls.clear, ['a']);
});

test('quitar durante start acaba en stop y no engaña al rail', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  const startStarted = deferred<void>();
  const startResult = deferred<StartOutcome>();
  harness.setStart(async () => {
    startStarted.resolve();
    return startResult.promise;
  });
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await startStarted.promise;
  harness.manager.requestEnabled('a', false);
  assert.deepEqual(harness.calls.stop, []);
  startResult.resolve({ state: 'ready' });
  await harness.manager.idle();

  assert.deepEqual(harness.calls.start, ['a']);
  assert.deepEqual(harness.calls.stop, ['a']);
  assert.equal(harness.runtimes.has('a'), false);
  assert.deepEqual(harness.calls.ready, []);
});

test('el reintento espera fuera de la cola y no arranca una app ya quitada', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  harness.setMissing(async () => ['Z:\\no-existe']);
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await harness.manager.idle();
  assert.deepEqual(harness.calls.start, []);
  assert.equal(harness.timers.length, 1);
  const staleRetry = harness.timers[0];
  assert.ok(staleRetry !== undefined);

  harness.manager.requestEnabled('a', false);
  await harness.manager.idle();
  assert.equal(harness.runtimes.has('a'), false);
  assert.deepEqual(harness.calls.stop, ['a']);

  staleRetry.callback();
  await flush();
  await harness.manager.idle();
  assert.deepEqual(harness.calls.start, []);
});

test('el reintento programado sí arranca cuando las carpetas responden', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  let missingFolders = true;
  harness.setMissing(async () => (missingFolders ? ['Z:\\no-existe'] : []));
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await harness.manager.idle();
  assert.deepEqual(harness.calls.start, []);

  missingFolders = false;
  harness.fireTimers();
  await flush();
  await harness.manager.idle();
  assert.deepEqual(harness.calls.start, ['a']);
  assert.equal(harness.runtimes.get('a')?.state, 'ready');
});

test('el arranque inicial encolado no arranca si la app se quita durante la comprobación', async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  const checkStarted = deferred<void>();
  const checkResult = deferred<string[]>();
  harness.setMissing(async () => {
    checkStarted.resolve();
    return checkResult.promise;
  });
  const entry = fakeEntry('a');
  const module = entry.create();
  const runtime: AppRuntime = {
    entry,
    module,
    state: 'starting',
    status: { badge: 'none', detail: '' },
    wired: false,
    watching: false,
  };
  harness.runtimes.set('a', runtime);
  harness.modules.set('a', module);
  harness.manager.seed('a', true);

  const preparing = harness.manager.prepare('a');
  await checkStarted.promise;
  harness.manager.requestEnabled('a', false);
  checkResult.resolve([]);
  await preparing;
  await harness.manager.idle();

  assert.deepEqual(harness.calls.start, []);
  assert.deepEqual(harness.calls.stop, ['a']);
  assert.equal(harness.runtimes.has('a'), false);
});

test('el cierre termina aunque un start no acabe nunca', { timeout: 2000 }, async () => {
  const harness = makeHarness();
  harness.addEntry('a');
  const startStarted = deferred<void>();
  harness.setStart(async () => {
    startStarted.resolve();
    return new Promise<StartOutcome>(() => {});
  });
  harness.manager.seed('a', false);

  harness.manager.requestEnabled('a', true);
  await startStarted.promise;
  harness.setNow(100);
  const shuttingDown = harness.manager.shutdown(1000);
  await flush();
  // Un `start` colgado solo consume un tercio: las demás apps conservan margen para guardar.
  assert.equal(harness.timers.at(-1)?.ms, 333);
  harness.advanceNow(333);
  harness.fireTimers();
  await shuttingDown;

  assert.equal(harness.calls.shutdown.length, 1);
  assert.equal(harness.calls.shutdown[0]?.capMs, 667);
  assert.deepEqual(harness.calls.shutdown[0]?.ids, ['a']);
});

/** App 'a' en marcha cuyo `stop` espera a `gate`; `events` guarda el orden real. */
async function runningWithSlowStop() {
  const harness = makeHarness();
  harness.addEntry('a');
  harness.manager.seed('a', false);
  harness.manager.requestEnabled('a', true);
  await harness.manager.idle();
  const events: string[] = [];
  const gate = deferred<void>();
  harness.setStart(async () => {
    events.push('start');
    return { state: 'ready' };
  });
  harness.setStop(async () => {
    events.push('stop:begin');
    await gate.promise;
    events.push('stop:end');
  });
  return { harness, events, gate };
}

test('quitar–poner–quitar rápido: no arranca antes de acabar el stop y acaba quitada', async () => {
  const { harness, events, gate } = await runningWithSlowStop();
  harness.manager.requestEnabled('a', false);
  await flush();
  harness.manager.requestEnabled('a', true);
  harness.manager.requestEnabled('a', false);
  await flush();
  assert.deepEqual(events, ['stop:begin']);
  gate.resolve();
  await harness.manager.idle();
  assert.deepEqual(events, ['stop:begin', 'stop:end']);
  assert.equal(harness.runtimes.has('a'), false);
});

test('quitar–poner rápido encadena el start después del stop y acaba puesta', async () => {
  const { harness, events, gate } = await runningWithSlowStop();
  harness.manager.requestEnabled('a', false);
  await flush();
  harness.manager.requestEnabled('a', true);
  await flush();
  assert.deepEqual(events, ['stop:begin']);
  gate.resolve();
  await harness.manager.idle();
  assert.deepEqual(events, ['stop:begin', 'stop:end', 'start']);
  assert.equal(harness.runtimes.get('a')?.state, 'ready');
});

test('el cierre espera a una app que se está quitando, hasta agotar el margen', { timeout: 2000 }, async () => {
  const { harness, events, gate } = await runningWithSlowStop();
  harness.manager.requestEnabled('a', false);
  await flush();
  let closed = false;
  const shuttingDown = harness.manager.shutdown(1000).then(() => {
    closed = true;
  });
  harness.advanceNow(333);
  harness.fireTimers();
  await flush();
  assert.equal(closed, false);
  assert.equal(harness.timers.at(-1)?.ms, 667);
  gate.resolve();
  await shuttingDown;
  assert.deepEqual(events, ['stop:begin', 'stop:end']);
});
