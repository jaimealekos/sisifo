// Pruebas del ciclo de vida: arranque con bloqueo, cierre ordenado con tope y take-over.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShutdown, instanceAction, isAppLockedError, shouldTakeOver, startApp, takeOverApp } from '../src/lifecycle.ts';
import type { AppContext, AppModule } from '../src/suite-contract.ts';

const CTX = {} as unknown as AppContext;

function fakeModule(id: string, overrides: Partial<AppModule> = {}): AppModule {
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
    ...overrides,
  };
}

function lockedError(pid: number): Error {
  const error = new Error('ocupado');
  error.name = 'AppLockedError';
  Object.assign(error, { pid });
  return error;
}

test('startApp arranca y carga el renderer cuando todo va bien', async () => {
  let loaded = false;
  const result = await startApp({
    module: fakeModule('memento'),
    context: CTX,
    loadRenderer: async () => {
      loaded = true;
    },
  });
  assert.deepEqual(result, { state: 'ready' });
  assert.equal(loaded, true);
});

test('un AppLockedError deja la app bloqueada y no carga su vista', async () => {
  let loaded = false;
  const result = await startApp({
    module: fakeModule('codice', {
      start: async () => {
        throw lockedError(4242);
      },
    }),
    context: CTX,
    loadRenderer: async () => {
      loaded = true;
    },
  });
  assert.deepEqual(result, { state: 'locked', lockedPid: 4242 });
  assert.equal(loaded, false);
});

test('otro error deja la app en estado error con el mensaje', async () => {
  const result = await startApp({
    module: fakeModule('memento', {
      start: async () => {
        throw new Error('sin datos');
      },
    }),
    context: CTX,
    loadRenderer: async () => {},
  });
  assert.equal(result.state, 'error');
  if (result.state === 'error') assert.match(result.error, /sin datos/);
});

test('isAppLockedError reconoce solo la forma esperada', () => {
  assert.equal(isAppLockedError(lockedError(1)), true);
  assert.equal(isAppLockedError(new Error('x')), false);
  assert.equal(isAppLockedError({ name: 'AppLockedError' }), false);
});

test('el cierre llama beforeQuit antes que stop', async () => {
  const calls: string[] = [];
  const modules = ['a', 'b'].map((id) =>
    fakeModule(id, {
      beforeQuit: async () => {
        calls.push(`before:${id}`);
      },
      stop: async () => {
        calls.push(`stop:${id}`);
      },
    }),
  );
  const shutdown = createShutdown(modules, { capMs: 1000, log: () => {} });
  assert.equal(await shutdown.shutdown(), true);
  assert.deepEqual(calls, ['before:a', 'before:b', 'stop:a', 'stop:b']);
});

test('el cierre respeta el tope aunque una app no responda', async () => {
  const stuck = fakeModule('stuck', {
    beforeQuit: () => new Promise<void>(() => {}),
  });
  const messages: string[] = [];
  const shutdown = createShutdown([stuck], { capMs: 20, log: (message) => messages.push(message) });
  assert.equal(await shutdown.shutdown(), false);
  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? '', /stuck/);
});

test('el cierre es idempotente', async () => {
  let calls = 0;
  const module = fakeModule('a', {
    beforeQuit: async () => {
      calls += 1;
    },
  });
  const shutdown = createShutdown([module], { capMs: 1000, log: () => {} });
  await Promise.all([shutdown.shutdown(), shutdown.shutdown()]);
  assert.equal(calls, 1);
});

test('take-over reintenta hasta que la app arranca', async () => {
  let quit = false;
  let attempts = 0;
  let clock = 0;
  await takeOverApp({
    quitStandalone: () => {
      quit = true;
    },
    tryStart: async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('aún no');
    },
    timeoutMs: 10000,
    intervalMs: 500,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  assert.equal(quit, true);
  assert.equal(attempts, 3);
});

test('take-over se rinde al agotar el plazo', async () => {
  let attempts = 0;
  let clock = 0;
  await assert.rejects(
    () =>
      takeOverApp({
        quitStandalone: () => {},
        tryStart: async () => {
          attempts += 1;
          throw new Error('nunca');
        },
        timeoutMs: 10000,
        intervalMs: 500,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
      }),
    /10000 ms/,
  );
  assert.equal(attempts, 21);
});

test('shouldTakeOver con la app bloqueada o con un take-over anterior fallido', () => {
  assert.equal(shouldTakeOver('locked', false), true);
  assert.equal(shouldTakeOver('error', false), true);
  assert.equal(shouldTakeOver('locked', true), false);
  assert.equal(shouldTakeOver('error', true), false);
  assert.equal(shouldTakeOver('ready', false), false);
  assert.equal(shouldTakeOver('starting', false), false);
});

test('la primera instancia arranca y la segunda muestra la ventana', () => {
  assert.equal(instanceAction([], false), 'start');
  assert.equal(instanceAction([], true), 'show');
});

test('--quit cierra tanto la primera instancia como la segunda', () => {
  assert.equal(instanceAction(['--quit'], false), 'quit');
  assert.equal(instanceAction(['--quit'], true), 'quit');
});

test('--hidden no cambia la decisión de la instancia', () => {
  assert.equal(instanceAction(['--hidden'], false), 'start');
  assert.equal(instanceAction(['--hidden'], true), 'show');
  assert.equal(instanceAction(['--hidden', '--quit'], false), 'quit');
});

test('take-over espera a que termine de cerrarse la app independiente', async () => {
  const calls: string[] = [];
  await takeOverApp({
    quitStandalone: async () => {
      await Promise.resolve();
      calls.push('quit');
    },
    tryStart: async () => {
      calls.push('start');
    },
    timeoutMs: 10000,
    intervalMs: 500,
    now: () => 0,
    sleep: async () => {},
  });
  assert.deepEqual(calls, ['quit', 'start']);
});
