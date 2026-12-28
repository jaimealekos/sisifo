import 'fake-indexeddb/auto';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { IdbIndexStore, clearIndex } from '../../../src/adapters/browser/idb-index.ts';
import type { IndexEntry, IndexSnapshot } from '../../../src/types.ts';

let vault = 0;

function newStore(): IdbIndexStore {
  vault += 1;
  return new IdbIndexStore(`vault-${vault}`);
}

function entry(id: string, over: Partial<IndexEntry> = {}): IndexEntry {
  return { id, path: `${id}.md`, version: 1, hash: '', size: 0, mtime: 0, ...over };
}

function ids(snapshot: IndexSnapshot): string[] {
  return snapshot.entries.map((e) => e.id).sort();
}

describe('IdbIndexStore', () => {
  it('load sin nada guardado devuelve el índice vacío', async () => {
    const store = newStore();
    assert.deepEqual(await store.load(), { cursor: 0, entries: [] });
  });

  it('commit aplica put, remove y cursor y persiste para otra instancia', async () => {
    const name = `vault-persist-${++vault}`;
    const store = new IdbIndexStore(name);

    await store.commit({ put: [entry('a'), entry('b'), entry('c')], cursor: 5 });
    await store.commit({ put: [entry('d')], remove: ['b'], cursor: 9 });

    const snapshot = await store.load();
    assert.equal(snapshot.cursor, 9);
    assert.deepEqual(ids(snapshot), ['a', 'c', 'd']);

    const other = await new IdbIndexStore(name).load();
    assert.equal(other.cursor, 9);
    assert.deepEqual(ids(other), ['a', 'c', 'd']);
  });

  it('un elemento sin id no aplica nada', async () => {
    const store = newStore();
    await store.commit({ put: [entry('ok')], cursor: 1 });

    await assert.rejects(
      () =>
        store.commit({
          put: [{ path: 'x.md', version: 1 } as unknown as IndexEntry],
          cursor: 2,
        }),
      /no válida/,
    );

    const snapshot = await store.load();
    assert.equal(snapshot.cursor, 1);
    assert.deepEqual(ids(snapshot), ['ok']);
  });

  it('un lote con una entrada inválida no aplica ninguna', async () => {
    const store = newStore();
    await assert.rejects(
      () =>
        store.commit({
          put: [entry('buena'), { path: 'x.md', version: 1 } as unknown as IndexEntry],
          cursor: 3,
        }),
      /no válida/,
    );
    assert.deepEqual(await store.load(), { cursor: 0, entries: [] });
  });

  it('un valor no clonable aborta la transacción y no aplica nada', async () => {
    const store = newStore();
    await store.commit({ put: [entry('ok')], cursor: 1 });

    const bad = entry('mala');
    (bad as unknown as { extra: () => void }).extra = () => {};

    await assert.rejects(() => store.commit({ put: [entry('otra'), bad], cursor: 2 }));

    const snapshot = await store.load();
    assert.equal(snapshot.cursor, 1);
    assert.deepEqual(ids(snapshot), ['ok']);
  });

  it('clearIndex vacía entradas y cursor del vault y no toca el de otro', async () => {
    const idb = new IDBFactory();
    const first = new IdbIndexStore('clear-1', idb);
    const second = new IdbIndexStore('clear-2', idb);
    await first.commit({ put: [entry('a')], cursor: 4 });
    await second.commit({ put: [entry('b')], cursor: 7 });

    await clearIndex('clear-1', idb);

    assert.deepEqual(await first.load(), { cursor: 0, entries: [] });
    const untouched = await second.load();
    assert.equal(untouched.cursor, 7);
    assert.deepEqual(ids(untouched), ['b']);
  });

  it('si abrir falla, el siguiente intento vuelve a abrir', async () => {
    let opens = 0;
    const factory = {
      open: () => {
        opens += 1;
        const request = {
          error: new Error('sin IndexedDB'),
          onupgradeneeded: null as null | (() => void),
          onsuccess: null as null | (() => void),
          onerror: null as null | (() => void),
        };
        setTimeout(() => request.onerror?.(), 0);
        return request;
      },
    } as unknown as IDBFactory;

    const store = new IdbIndexStore('vault-open-fail', factory);
    await assert.rejects(() => store.load(), /No se pudo abrir/);
    await assert.rejects(() => store.load(), /No se pudo abrir/);
    assert.equal(opens, 2);
  });
});
