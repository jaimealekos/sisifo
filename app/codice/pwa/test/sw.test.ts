import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createMemoryRoot, encode } from '../../core/test/support/memory-opfs.ts';
import { registerServiceWorker, type SwScope } from '../src/sw.ts';

const ORIGIN = 'https://codice.example';

// --- Dobles de globales: se restauran tras cada prueba. ---
const saved = new Map<string, PropertyDescriptor | undefined>();

function stub(name: string, value: unknown): void {
  if (!saved.has(name)) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, descriptor);
  }
  saved.clear();
});

interface FakeSw {
  sw: SwScope;
  listeners: Map<string, (event: unknown) => void>;
  calls: { skipWaiting: number; claim: number };
}

function fakeSw(): FakeSw {
  const listeners = new Map<string, (event: unknown) => void>();
  const calls = { skipWaiting: 0, claim: 0 };
  const sw = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    skipWaiting: async () => {
      calls.skipWaiting += 1;
    },
    clients: {
      claim: async () => {
        calls.claim += 1;
      },
      matchAll: async () => [],
    },
  } as unknown as SwScope;
  return { sw, listeners, calls };
}

function listener(fake: FakeSw, type: string): (event: never) => void {
  const value = fake.listeners.get(type);
  assert.ok(value !== undefined, `no se registró ningún listener de ${type}`);
  return value as (event: never) => void;
}

/** Sustituye la API global de cachés y devuelve las claves borradas. */
function stubCaches(keys: string[] = []): { deleted: string[] } {
  const deleted: string[] = [];
  stub('caches', {
    open: async () => ({ addAll: async () => {}, match: async () => undefined, put: async () => {} }),
    keys: async () => keys,
    delete: async (key: string) => {
      deleted.push(key);
      return true;
    },
    match: async () => undefined,
  });
  return { deleted };
}

function captureConsole(method: 'warn' | 'error'): { calls: unknown[][]; restore: () => void } {
  const original = console[method];
  const calls: unknown[][] = [];
  console[method] = (...args: unknown[]) => {
    calls.push(args);
  };
  return {
    calls,
    restore: () => {
      console[method] = original;
    },
  };
}

/** Despacha una petición de fetch y devuelve la respuesta que el SW decide servir. */
function respondTo(dispatch: (event: never) => void, request: Request): Promise<Response> {
  let captured: Promise<Response> | undefined;
  dispatch({
    request,
    respondWith: (response: Response | Promise<Response>) => {
      captured = Promise.resolve(response);
    },
  } as never);
  assert.ok(captured !== undefined, 'el service worker no llamó a respondWith');
  return captured;
}

describe('registerServiceWorker', () => {
  it('install precarga el app shell sin pedir skipWaiting', async () => {
    const fake = fakeSw();
    stubCaches();
    registerServiceWorker(fake.sw);

    let waited: Promise<unknown> | undefined;
    listener(fake, 'install')({ waitUntil: (promise: Promise<unknown>) => (waited = promise) } as never);
    assert.equal(fake.calls.skipWaiting, 0);
    await waited;
    assert.equal(fake.calls.skipWaiting, 0);
  });

  it('activate borra las cachés antiguas y reclama los clientes', async () => {
    const fake = fakeSw();
    const caches = stubCaches(['codice-pwa-vieja', 'codice-pwa-dev']);
    registerServiceWorker(fake.sw);

    let waited: Promise<unknown> | undefined;
    listener(fake, 'activate')({ waitUntil: (promise: Promise<unknown>) => (waited = promise) } as never);
    await waited;

    assert.deepEqual(caches.deleted, ['codice-pwa-vieja']);
    assert.equal(fake.calls.claim, 1);
  });

  it('message SKIP_WAITING sí pide skipWaiting', async () => {
    const fake = fakeSw();
    registerServiceWorker(fake.sw);
    listener(fake, 'message')({ data: { type: 'SKIP_WAITING' } } as never);
    await delay(0);
    assert.equal(fake.calls.skipWaiting, 1);
  });

  it('un message de otro tipo no pide skipWaiting', async () => {
    const fake = fakeSw();
    registerServiceWorker(fake.sw);
    listener(fake, 'message')({ data: { type: 'OTRO' } } as never);
    await delay(0);
    assert.equal(fake.calls.skipWaiting, 0);
  });

  it('una petición de otro origen no se responde desde el service worker', () => {
    const fake = fakeSw();
    registerServiceWorker(fake.sw);
    let responded = false;
    listener(fake, 'fetch')({
      request: new Request('https://otro.example/app.js'),
      respondWith: () => {
        responded = true;
      },
    } as never);
    assert.equal(responded, false);
  });

  it('sirve un fichero del vault desde OPFS', async () => {
    const root = createMemoryRoot();
    const vaults = await root.getDirectoryHandle('vaults', { create: true });
    const vault = await vaults.getDirectoryHandle('v1', { create: true });
    const file = await vault.getFileHandle('a.md', { create: true });
    const writable = await file.createWritable();
    await writable.write(encode('hola'));
    await writable.close();
    stub('navigator', { storage: { getDirectory: async () => root } });

    const fake = fakeSw();
    registerServiceWorker(fake.sw);
    const response = await respondTo(listener(fake, 'fetch'), new Request(`${ORIGIN}/vault-file/v1/a.md`));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'hola');
    assert.equal(response.headers.get('Content-Type'), 'text/markdown');
  });

  it('un fichero ausente responde 404', async () => {
    stub('navigator', { storage: { getDirectory: async () => createMemoryRoot() } });
    const fake = fakeSw();
    registerServiceWorker(fake.sw);
    const response = await respondTo(listener(fake, 'fetch'), new Request(`${ORIGIN}/vault-file/v1/no.md`));
    assert.equal(response.status, 404);
  });

  it('un fallo distinto de NotFoundError se registra y responde 500', async () => {
    stub('navigator', {
      storage: {
        getDirectory: async () => {
          throw new Error('OPFS roto');
        },
      },
    });
    const capture = captureConsole('error');
    try {
      const fake = fakeSw();
      registerServiceWorker(fake.sw);
      const response = await respondTo(listener(fake, 'fetch'), new Request(`${ORIGIN}/vault-file/v1/a.md`));
      assert.equal(response.status, 500);
      assert.equal(capture.calls.length, 1);
    } finally {
      capture.restore();
    }
  });
});
