import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createJournal } from '../../src/sync/journal.ts';
import type { JournalStore } from '../../src/sync/journal.ts';
import type { SyncLogEntry } from '../../src/types.ts';

let counter = 0;

function entry(at: number): SyncLogEntry {
  counter += 1;
  return { at, action: 'uploaded', direction: 'up', path: `nota-${counter}.md`, bytes: at };
}

class MemoryJournalStore implements JournalStore {
  readonly saved: SyncLogEntry[][] = [];
  failNext = false;
  private readonly initial: SyncLogEntry[];

  constructor(initial: SyncLogEntry[] = []) {
    this.initial = initial;
  }

  async load(): Promise<SyncLogEntry[]> {
    return this.initial.slice();
  }

  async save(entries: SyncLogEntry[]): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('disco lleno');
    }
    this.saved.push(entries.slice());
  }

  get calls(): number {
    return this.saved.length;
  }

  get last(): SyncLogEntry[] {
    return this.saved[this.saved.length - 1] ?? [];
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe('core-journal: criterio de aceptación', () => {
  it('append añade entradas y entries las devuelve en orden', async () => {
    const store = new MemoryJournalStore();
    const journal = createJournal(store, { saveDelayMs: 50 });
    const first = entry(1);
    const second = entry(2);

    journal.append(first);
    journal.append(second);

    assert.deepEqual(journal.entries(), [first, second]);
    await journal.flush();
  });

  it('el anillo descarta las entradas más antiguas al pasar limit', async () => {
    const store = new MemoryJournalStore();
    const journal = createJournal(store, { limit: 3, saveDelayMs: 50 });
    const items = [entry(1), entry(2), entry(3), entry(4)];

    for (const item of items) journal.append(item);

    assert.deepEqual(journal.entries(), items.slice(1));
    await journal.flush();
  });

  it('varias append producen un solo guardado diferido', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const store = new MemoryJournalStore();
      const journal = createJournal(store, { saveDelayMs: 2000 });

      journal.append(entry(1));
      journal.append(entry(2));
      assert.equal(store.calls, 0);

      mock.timers.tick(1999);
      await settle();
      assert.equal(store.calls, 0);

      mock.timers.tick(1);
      await settle();
      assert.equal(store.calls, 1);
      assert.equal(store.last.length, 2);
    } finally {
      mock.timers.reset();
    }
  });

  it('flush guarda ya y espera al guardado', async () => {
    const store = new MemoryJournalStore();
    const journal = createJournal(store, { saveDelayMs: 2000 });
    const only = entry(1);

    journal.append(only);
    await journal.flush();

    assert.equal(store.calls, 1);
    assert.deepEqual(store.last, [only]);
  });

  it('load inicial recupera las entradas guardadas', async () => {
    const saved = [entry(1), entry(2)];
    const store = new MemoryJournalStore(saved);
    const journal = createJournal(store);

    await journal.flush();

    assert.deepEqual(journal.entries(), saved);
    assert.equal(store.calls, 0);
  });

  it('ready espera a la carga inicial y entries incluye lo guardado', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const saved = [entry(1)];
    const store: JournalStore = {
      load: async () => {
        await gate;
        return saved.slice();
      },
      save: async () => {},
    };
    const journal = createJournal(store);
    const appended = entry(2);
    journal.append(appended);

    let finished = false;
    void journal.ready.then(() => {
      finished = true;
    });
    await settle();
    assert.equal(finished, false);
    assert.deepEqual(journal.entries(), [appended]);

    release();
    await journal.ready;
    assert.equal(finished, true);
    assert.deepEqual(journal.entries(), [saved[0], appended]);
  });

  it('un save que falla se informa y la entrada se reintenta en el siguiente', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const originalError = console.error;
    const errors: unknown[] = [];
    console.error = (...args: unknown[]) => {
      errors.push(args[0]);
    };
    try {
      const store = new MemoryJournalStore();
      store.failNext = true;
      const journal = createJournal(store, { saveDelayMs: 2000 });
      const first = entry(1);

      journal.append(first);
      mock.timers.tick(2000);
      await settle();

      assert.equal(errors.length, 1);
      assert.equal(store.calls, 0);
      assert.deepEqual(journal.entries(), [first]);

      const second = entry(2);
      journal.append(second);
      mock.timers.tick(2000);
      await settle();

      assert.equal(store.calls, 1);
      assert.deepEqual(store.last, [first, second]);
    } finally {
      console.error = originalError;
      mock.timers.reset();
    }
  });

  it('si load falla, no guarda nada y avisa una sola vez', async () => {
    const originalError = console.error;
    const errors: unknown[] = [];
    console.error = (...args: unknown[]) => {
      errors.push(args[0]);
    };
    try {
      let saves = 0;
      const store: JournalStore = {
        load: async () => {
          throw new Error('registro ilegible');
        },
        save: async () => {
          saves += 1;
        },
      };
      const journal = createJournal(store, { saveDelayMs: 10 });
      const first = entry(1);

      journal.append(first);
      await journal.flush();

      assert.equal(saves, 0);
      assert.equal(errors.length, 1);
      assert.deepEqual(journal.entries(), [first]);
    } finally {
      console.error = originalError;
    }
  });
});
