import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { IDBFactory } from 'fake-indexeddb';
import type { SyncLogEntry } from '@codice/core';
import { IdbIndexStore } from '@codice/core/browser';
import type { VaultRef } from '@codice/app/platform';
import { checkServer, createPwaPlatform } from '../src/platform-pwa.ts';
import { IdbJournalStore } from '../src/journal-store.ts';
import { createMemoryRoot } from '../../core/test/support/memory-opfs.ts';

const INDEX_ENTRY = { id: 'a', path: 'a.md', version: 1, hash: 'h', size: 1, mtime: 1 };
const LOG_ENTRY: SyncLogEntry = { at: 1, action: 'uploaded', direction: 'up', path: 'a.md' };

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

interface FakeEventTarget {
  visibilityState: 'visible' | 'hidden';
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  dispatch(type: string): void;
}

function fakeEventTarget(visibility: 'visible' | 'hidden' = 'visible'): FakeEventTarget {
  const listeners = new Map<string, Set<() => void>>();
  return {
    visibilityState: visibility,
    addEventListener: (type, listener) => {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
    dispatch: (type) => {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
  };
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

describe('checkServer', () => {
  it('un servidor válido devuelve la info de whoami', async () => {
    let device: string | null = null;
    stub('fetch', async (_url: string, init?: RequestInit) => {
      device = new Headers(init?.headers).get('X-Codice-Device');
      return new Response(JSON.stringify({ user: 'usuario', device: 'iPhone', mode: 'dev' }), { status: 200 });
    });
    assert.deepEqual(await checkServer('https://codice.example', 'iPhone'), {
      ok: true,
      info: { user: 'usuario', device: 'iPhone', mode: 'dev' },
    });
    assert.equal(device, 'iPhone', 'el servidor exige X-Codice-Device');
  });

  it('403 → forbidden', async () => {
    stub('fetch', async () => new Response('', { status: 403 }));
    assert.deepEqual(await checkServer('https://codice.example', 'iPhone'), { ok: false, reason: 'forbidden' });
  });

  it('red caída → unreachable', async () => {
    stub('fetch', async () => {
      throw new TypeError('failed to fetch');
    });
    assert.deepEqual(await checkServer('https://codice.example', 'iPhone'), { ok: false, reason: 'unreachable' });
  });

  it('tiempo agotado → unreachable', async () => {
    stub(
      'fetch',
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    assert.deepEqual(await checkServer('https://codice.example', 'iPhone', 10), { ok: false, reason: 'unreachable' });
  });

  it('url no válida → invalid-url sin llamar a la red', async () => {
    let called = false;
    stub('fetch', async () => {
      called = true;
      return new Response('');
    });
    assert.deepEqual(await checkServer('ftp://codice.example', 'iPhone'), { ok: false, reason: 'invalid-url' });
    assert.equal(called, false);
  });
});

describe('onBeforeQuit', () => {
  it('al ocultarse llama al oyente de guardado', async () => {
    const doc = fakeEventTarget('hidden');
    stub('document', doc);
    stub('window', fakeEventTarget());
    let saves = 0;
    const off = createPwaPlatform().onBeforeQuit(async () => {
      saves += 1;
    });
    try {
      doc.dispatch('visibilitychange');
      await delay(0);
      assert.equal(saves, 1);
    } finally {
      off();
    }
  });

  it('al volver a visible sin host abierto no sincroniza ni falla', async () => {
    const doc = fakeEventTarget('visible');
    stub('document', doc);
    stub('window', fakeEventTarget());
    const capture = captureConsole('warn');
    try {
      let saves = 0;
      createPwaPlatform().onBeforeQuit(async () => {
        saves += 1;
      });
      doc.dispatch('visibilitychange');
      await delay(0);
      assert.equal(saves, 0);
      assert.equal(capture.calls.length, 0);
    } finally {
      capture.restore();
    }
  });

  it('si el oyente de guardado rechaza, registra el error', async () => {
    const doc = fakeEventTarget('hidden');
    stub('document', doc);
    stub('window', fakeEventTarget());
    const capture = captureConsole('error');
    try {
      const off = createPwaPlatform().onBeforeQuit(async () => {
        throw new Error('el volcado falló');
      });
      try {
        doc.dispatch('visibilitychange');
        await delay(0);
        assert.equal(capture.calls.length, 1);
      } finally {
        off();
      }
    } finally {
      capture.restore();
    }
  });

  it('tras cerrar el vault, volver a visible no sincroniza ni avisa', async () => {
    const doc = fakeEventTarget('visible');
    stub('document', doc);
    stub('window', fakeEventTarget());
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    stub('navigator', { storage: { getDirectory: async () => createMemoryRoot() }, userAgent: 'Linux; Android 14' });
    const capture = captureConsole('warn');
    try {
      const platform = createPwaPlatform();
      const off = platform.onBeforeQuit(async () => {});
      try {
        const host = await platform.openVault({ localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: null });
        let syncs = 0;
        host.syncNow = async () => {
          syncs += 1;
          return {} as never;
        };
        await host.close();
        doc.dispatch('visibilitychange');
        await delay(0);
        assert.equal(syncs, 0);
        assert.equal(capture.calls.length, 0);
      } finally {
        off();
      }
    } finally {
      capture.restore();
    }
  });

  it('al volver a visible con un vault abierto sincroniza y registra el fallo sin silenciarlo', async () => {
    const doc = fakeEventTarget('visible');
    stub('document', doc);
    stub('window', fakeEventTarget());
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    stub('navigator', { storage: { getDirectory: async () => createMemoryRoot() }, userAgent: 'Linux; Android 14' });
    const capture = captureConsole('warn');
    try {
      const platform = createPwaPlatform();
      platform.onBeforeQuit(async () => {});
      await platform.openVault({ localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: null });
      doc.dispatch('visibilitychange');
      await delay(0);
      assert.equal(capture.calls.length, 1);
    } finally {
      capture.restore();
    }
  });

  /** Abre un vault y registra el guardado; `order` anota «save» y el syncNow por defecto «sync». */
  async function openVaultForBackground(
    doc: FakeEventTarget,
    order: string[],
    syncNow: () => Promise<never> = async () => {
      order.push('sync');
      return {} as never;
    },
  ): Promise<{ off: () => void; win: FakeEventTarget }> {
    const win = fakeEventTarget();
    stub('document', doc);
    stub('window', win);
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    stub('navigator', { storage: { getDirectory: async () => createMemoryRoot() }, userAgent: 'Linux; Android 14' });
    const platform = createPwaPlatform();
    const off = platform.onBeforeQuit(async () => {
      await delay(0);
      order.push('save');
    });
    const host = await platform.openVault({ localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: null });
    host.syncNow = syncNow;
    return { off, win };
  }

  it('al ocultarse guarda y después sincroniza, sin esperar el debounce', async () => {
    const doc = fakeEventTarget('hidden');
    const order: string[] = [];
    const { off } = await openVaultForBackground(doc, order);
    try {
      doc.dispatch('visibilitychange');
      await delay(10);
      assert.deepEqual(order, ['save', 'sync']);
    } finally {
      off();
    }
  });

  it('pagehide guarda y sincroniza el vault abierto', async () => {
    const doc = fakeEventTarget('hidden');
    const order: string[] = [];
    const { off, win } = await openVaultForBackground(doc, order);
    try {
      win.dispatch('pagehide');
      await delay(10);
      assert.deepEqual(order, ['save', 'sync']);
    } finally {
      off();
    }
  });

  it('pagehide tras ocultarse no repite el guardado ni la sincronización', async () => {
    const doc = fakeEventTarget('hidden');
    const order: string[] = [];
    const { off, win } = await openVaultForBackground(doc, order);
    try {
      doc.dispatch('visibilitychange');
      await delay(10);
      win.dispatch('pagehide');
      await delay(10);
      assert.deepEqual(order, ['save', 'sync']);
    } finally {
      off();
    }
  });

  it('al volver a visible se rearma: el siguiente ocultado vuelve a guardar', async () => {
    const doc = fakeEventTarget('hidden');
    const order: string[] = [];
    const { off } = await openVaultForBackground(doc, order);
    try {
      doc.dispatch('visibilitychange');
      await delay(10);
      doc.visibilityState = 'visible';
      doc.dispatch('visibilitychange');
      await delay(10);
      doc.visibilityState = 'hidden';
      doc.dispatch('visibilitychange');
      await delay(10);
      assert.deepEqual(order, ['save', 'sync', 'sync', 'save', 'sync']);
    } finally {
      off();
    }
  });

  it('si syncNow falla al ocultarse, avisa con console.warn', async () => {
    const doc = fakeEventTarget('hidden');
    const order: string[] = [];
    const capture = captureConsole('warn');
    try {
      const { off } = await openVaultForBackground(doc, order, async () => {
        throw new Error('sin red');
      });
      try {
        doc.dispatch('visibilitychange');
        await delay(10);
        assert.deepEqual(order, ['save']);
        assert.equal(capture.calls.length, 1);
      } finally {
        off();
      }
    } finally {
      capture.restore();
    }
  });
});

describe('createVault', () => {
  it('crea el vault remoto y lo vincula', async () => {
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    const calls: { url: string; init?: RequestInit }[] = [];
    stub('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ name: 'Cuaderno', seq: 1, files: 0 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const vault = await createPwaPlatform().createVault('/ignorado', 'Cuaderno');

    assert.equal(vault.name, 'Cuaderno');
    assert.equal(vault.folder, null);
    assert.equal(vault.remoteVaultId, 'Cuaderno');
    assert.ok(vault.localId.length > 0);
    assert.equal(calls.length, 1);
    assert.match(calls[0]?.url ?? '', /\/api\/v1\/vaults$/);
    assert.equal(calls[0]?.init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), { name: 'Cuaderno' });
  });
});

describe('linkVault', () => {
  it('al cambiar de vault vacía el índice local anterior', async () => {
    stub('location', { origin: 'https://codice.example' });
    const idb = new IDBFactory();
    stub('indexedDB', idb);
    const index = new IdbIndexStore('v1', idb);
    await index.commit({ cursor: 5, put: [INDEX_ENTRY] });

    const ref: VaultRef = { localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: 'viejo' };
    const linked = await createPwaPlatform().linkVault(ref, { id: 'nuevo', name: 'Nuevo', files: 0 });

    assert.equal(linked.remoteVaultId, 'nuevo');
    assert.equal((await index.load()).entries.length, 0);
  });

  it('al mismo vault no toca el índice local', async () => {
    stub('location', { origin: 'https://codice.example' });
    const idb = new IDBFactory();
    stub('indexedDB', idb);
    const index = new IdbIndexStore('v1', idb);
    await index.commit({ cursor: 5, put: [INDEX_ENTRY] });

    const ref: VaultRef = { localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: 'cuaderno' };
    await createPwaPlatform().linkVault(ref, { id: 'cuaderno', name: 'Cuaderno', files: 0 });

    assert.equal((await index.load()).entries.length, 1);
  });

  it('al cambiar de servidor vacía índice y registro del mismo vault', async () => {
    stub('location', { origin: 'https://codice.example' });
    const idb = new IDBFactory();
    stub('indexedDB', idb);
    const index = new IdbIndexStore('v1', idb);
    await index.commit({ cursor: 5, put: [INDEX_ENTRY] });
    const journal = new IdbJournalStore('v1', idb);
    await journal.save([LOG_ENTRY]);

    const platform = createPwaPlatform();
    const before = await platform.loadSettings();
    const ref: VaultRef = { localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: 'cuaderno' };
    await platform.linkVault(ref, { id: 'cuaderno', name: 'Cuaderno', files: 0 });

    await platform.saveSettings({ ...before, serverUrl: 'https://otro.example' });
    await platform.linkVault(ref, { id: 'cuaderno', name: 'Cuaderno', files: 0 });

    assert.equal((await index.load()).entries.length, 0);
    assert.deepEqual(await journal.load(), []);
  });

  it('cierra el host abierto de ese vault antes de limpiar', async () => {
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    stub('navigator', { storage: { getDirectory: async () => createMemoryRoot() }, userAgent: 'Linux; Android 14' });

    const platform = createPwaPlatform();
    const ref: VaultRef = { localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: null };
    const host = await platform.openVault(ref);
    let closed = false;
    host.close = async () => {
      closed = true;
    };

    await platform.linkVault(ref, { id: 'nuevo', name: 'Nuevo', files: 0 });

    assert.equal(closed, true);
  });
});

describe('deleteRemoteVault', () => {
  it('hace DELETE al vault con el dispositivo configurado', async () => {
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    const calls: { url: string; init?: RequestInit }[] = [];
    stub('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 204 });
    });

    await createPwaPlatform().deleteRemoteVault('Mi Cuaderno');

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, 'https://codice.example/api/v1/vaults/Mi%20Cuaderno');
    assert.equal(calls[0]?.init?.method, 'DELETE');
    assert.equal(new Headers(calls[0]?.init?.headers).get('X-Codice-Device'), 'iPhone');
  });

  it('propaga el ServerError 404 del servidor', async () => {
    stub('location', { origin: 'https://codice.example' });
    stub('indexedDB', new IDBFactory());
    stub(
      'fetch',
      async () =>
        new Response(JSON.stringify({ code: 'vault_not_found', message: 'no existe' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
    );

    await assert.rejects(() => createPwaPlatform().deleteRemoteVault('Fantasma'), /no existe/);
  });
});
