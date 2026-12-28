import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import type { SyncLogEntry } from '@codice/core';
import { IdbJournalStore, clearJournal } from '../src/journal-store.ts';

const ENTRY: SyncLogEntry = { at: 1700000000000, action: 'uploaded', direction: 'up', path: 'a.md', bytes: 4 };

describe('IdbJournalStore', () => {
  it('sin registro guardado devuelve []', async () => {
    const store = new IdbJournalStore('v1', new IDBFactory());
    assert.deepEqual(await store.load(), []);
  });

  it('guarda y recupera las entradas del vault (ida y vuelta)', async () => {
    const idb = new IDBFactory();
    const store = new IdbJournalStore('v1', idb);
    await store.save([ENTRY, { at: 2, action: 'cycle-end', direction: 'none' }]);
    assert.deepEqual(await store.load(), [ENTRY, { at: 2, action: 'cycle-end', direction: 'none' }]);
  });

  it('cada vault tiene su propia clave', async () => {
    const idb = new IDBFactory();
    const first = new IdbJournalStore('v1', idb);
    const second = new IdbJournalStore('v2', idb);
    await first.save([ENTRY]);
    assert.deepEqual(await first.load(), [ENTRY]);
    assert.deepEqual(await second.load(), []);
  });

  it('clearJournal vacía el registro del vault y no el de otro', async () => {
    const idb = new IDBFactory();
    const first = new IdbJournalStore('v1', idb);
    const second = new IdbJournalStore('v2', idb);
    await first.save([ENTRY]);
    await second.save([ENTRY]);

    await clearJournal('v1', idb);

    assert.deepEqual(await first.load(), []);
    assert.deepEqual(await second.load(), [ENTRY]);
  });
});
