import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContactStore, SourceError, emptyFields } from '../src/node.ts';
import type {
  BookConfig,
  ContactFields,
  ContactSource,
  RemoteBook,
  StoredContact,
} from '../src/node.ts';
import { setWriteProbe } from '../src/store/atomic.ts';

function fields(patch: Partial<ContactFields> = {}): ContactFields {
  return { ...emptyFields(), ...patch };
}

function makeIds(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}

function makeClock(): () => number {
  let now = 1000;
  return () => (now += 1);
}

async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'contactos-store-'));
}

const CAPABILITIES = {
  readOnly: false,
  fields: [] as const,
  maxEmails: null,
  emailLabels: true,
  phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'] as const,
  customLabels: true,
  birthdayWithoutYear: true,
};

class FakeSource implements ContactSource {
  readonly book: RemoteBook = { remoteId: 'remote-book', name: 'Libreta', capabilities: CAPABILITIES };
  readonly contacts = new Map<string, Omit<StoredContact, 'bookId'>>();
  createCalls = 0;
  updateCalls = 0;
  removeCalls = 0;
  readonly updateRemoteIds: string[] = [];
  readonly sentUpdates: ContactFields[] = [];
  readonly updateOptions: Array<{ force?: boolean } | undefined> = [];
  afterCreate?: () => void;
  updateFailure?: (remoteId: string, callIndex: number) => SourceError | null;
  onFetch?: (remoteIds: string[]) => Promise<void> | void;
  onCreate?: () => Promise<void>;
  onUpdate?: () => Promise<void>;
  createFailure?: (contactFields: ContactFields) => SourceError | null;
  removeFailure?: SourceError;
  /** Lo que el servicio conserva de unos campos; por defecto, todo. */
  normalize: (contactFields: ContactFields) => ContactFields = (contactFields) => structuredClone(contactFields);
  private nextId = 0;
  private nextVersion = 0;

  private version(): string {
    this.nextVersion += 1;
    return `v${this.nextVersion}`;
  }

  seed(remoteId: string, contactFields: ContactFields, version = this.version()): void {
    this.contacts.set(remoteId, {
      remoteId,
      version,
      raw: JSON.stringify(contactFields),
      fields: structuredClone(contactFields),
      photo: null,
    });
  }

  listBooks(): Promise<RemoteBook[]> {
    return Promise.resolve([this.book]);
  }

  listVersions(): Promise<Map<string, string | null>> {
    const versions = new Map<string, string | null>();
    for (const contact of this.contacts.values()) {
      versions.set(contact.remoteId, contact.version);
    }
    return Promise.resolve(versions);
  }

  async fetch(_book: RemoteBook, remoteIds: string[]): Promise<Array<Omit<StoredContact, 'bookId'>>> {
    if (this.onFetch !== undefined) await this.onFetch(remoteIds);
    const result: Array<Omit<StoredContact, 'bookId'>> = [];
    for (const remoteId of remoteIds) {
      const contact = this.contacts.get(remoteId);
      if (contact !== undefined) result.push(structuredClone(contact));
    }
    return result;
  }

  storedFields(_book: RemoteBook, contactFields: ContactFields): ContactFields {
    return this.normalize(contactFields);
  }

  async create(_book: RemoteBook, contactFields: ContactFields): Promise<Omit<StoredContact, 'bookId'>> {
    this.createCalls += 1;
    if (this.onCreate !== undefined) await this.onCreate();
    const failure = this.createFailure?.(contactFields) ?? null;
    if (failure !== null) throw failure;
    this.nextId += 1;
    const remoteId = `srv-${this.nextId}`;
    const contact: Omit<StoredContact, 'bookId'> = {
      remoteId,
      version: this.version(),
      raw: JSON.stringify(contactFields),
      fields: this.normalize(contactFields),
      photo: null,
    };
    this.contacts.set(remoteId, contact);
    if (this.afterCreate !== undefined) this.afterCreate();
    return structuredClone(contact);
  }

  async update(
    _book: RemoteBook,
    current: Omit<StoredContact, 'bookId'>,
    contactFields: ContactFields,
    opts?: { force?: boolean },
  ): Promise<Omit<StoredContact, 'bookId'>> {
    this.updateCalls += 1;
    this.updateRemoteIds.push(current.remoteId);
    this.updateOptions.push(opts);
    this.sentUpdates.push(structuredClone(contactFields));
    if (this.onUpdate !== undefined) await this.onUpdate();
    if (this.updateFailure !== undefined) {
      const error = this.updateFailure(current.remoteId, this.updateCalls);
      if (error !== null) throw error;
    }
    const stored = this.contacts.get(current.remoteId);
    if (stored === undefined) {
      throw new SourceError('notFound', 'no existe en el servidor');
    }
    if (opts?.force !== true && stored.version !== current.version) {
      throw new SourceError('conflict', 'versión distinta en el servidor');
    }
    const updated: Omit<StoredContact, 'bookId'> = {
      remoteId: current.remoteId,
      version: this.version(),
      raw: JSON.stringify(contactFields),
      fields: this.normalize(contactFields),
      photo: stored.photo,
    };
    this.contacts.set(current.remoteId, updated);
    return structuredClone(updated);
  }

  remove(_book: RemoteBook, remoteId: string, version: string | null): Promise<void> {
    this.removeCalls += 1;
    if (this.removeFailure !== undefined) return Promise.reject(this.removeFailure);
    const stored = this.contacts.get(remoteId);
    if (stored === undefined) return Promise.resolve();
    if (version !== null && stored.version !== version) {
      return Promise.reject(new SourceError('conflict', 'versión distinta en el servidor'));
    }
    this.contacts.delete(remoteId);
    return Promise.resolve();
  }
}

function bookOf(source: FakeSource): BookConfig {
  return { id: 'b1', accountId: 'a1', remote: source.book };
}

describe('ContactStore', () => {
  it('criterio 1: editar sin conexión, reabrir y fundir los cambios en una escritura', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ givenName: 'Ana', familyName: 'Pérez', notes: 'original' }), 'v1');
    const book = bookOf(source);
    const newId = makeIds();
    const now = makeClock();
    const store = await ContactStore.open(dir, newId, now);
    const first = await store.sync(book, source);
    assert.equal(first.error, null);
    assert.equal(first.changed, 1);
    assert.equal(store.contacts(['b1']).length, 1);

    await store.update('b1', 'r1', fields({ givenName: 'Ana', familyName: 'Pérez', notes: 'cambio 1' }));
    await store.update(
      'b1',
      'r1',
      fields({ givenName: 'Ana', familyName: 'Pérez', notes: 'cambio 2', company: 'ACME' }),
    );
    assert.equal(store.pending().length, 1);
    const pendingOp = store.pending()[0]!;
    assert.equal(pendingOp.kind, 'update');
    if (pendingOp.kind === 'update') assert.equal(pendingOp.base.notes, 'original');

    const reopened = await ContactStore.open(dir, newId, now);
    assert.equal(reopened.pending().length, 1);
    assert.equal(reopened.contacts(['b1'])[0]!.fields.notes, 'cambio 2');

    const result = await reopened.sync(book, source);
    assert.equal(result.error, null);
    assert.equal(source.updateCalls, 1);
    assert.equal(result.pushed, 1);
    assert.equal(source.contacts.get('r1')!.fields.notes, 'cambio 2');
    assert.equal(source.contacts.get('r1')!.fields.company, 'ACME');
    assert.equal(reopened.pending().length, 0);
    assert.equal(reopened.contacts(['b1'])[0]!.fields.notes, 'cambio 2');
  });

  it('criterio 2: conflicto deja la versión del servidor y reaplicar sube con force', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ displayName: 'Original' }), 'v1');
    const book = bookOf(source);
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    await store.sync(book, source);

    await store.update('b1', 'r1', fields({ displayName: 'Local' }));
    source.seed('r1', fields({ displayName: 'Servidor' }), 'v2');
    const result = await store.sync(book, source);
    assert.equal(result.error, null);
    assert.equal(result.conflicts, 1);
    assert.equal(store.contacts(['b1'])[0]!.fields.displayName, 'Servidor');
    assert.equal(store.pending().length, 0);
    assert.equal(store.conflicts().length, 1);
    const conflict = store.conflicts()[0]!;
    assert.equal(conflict.localFields.displayName, 'Local');

    await store.reapplyConflict(conflict.id);
    assert.equal(store.conflicts().length, 0);
    assert.equal(store.pending().length, 1);
    const op = store.pending()[0]!;
    assert.equal(op.kind, 'update');
    if (op.kind === 'update') assert.equal(op.force, true);

    const second = await store.sync(book, source);
    assert.equal(second.error, null);
    assert.equal(second.pushed, 1);
    assert.equal(source.updateOptions.at(-1)?.force, true);
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'Local');
  });

  it('criterio 3: lista vacía con 6 contactos locales no borra ninguno y devuelve protocol', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    for (let i = 1; i <= 6; i += 1) {
      source.seed(`r${i}`, fields({ displayName: `Contacto ${i}` }), `v${i}`);
    }
    const book = bookOf(source);
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    await store.sync(book, source);
    assert.equal(store.contacts(['b1']).length, 6);

    source.contacts.clear();
    const result = await store.sync(book, source);
    assert.ok(result.error instanceof SourceError);
    assert.equal(result.error.kind, 'protocol');
    assert.equal(result.changed, 0);
    assert.equal(store.contacts(['b1']).length, 6);
  });

  it('criterio 4: network a mitad no repite lo subido y deja el resto en la cola', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ displayName: 'viejo r1' }), 'v1');
    source.seed('r2', fields({ displayName: 'viejo r2' }), 'v2');
    const book = bookOf(source);
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    await store.sync(book, source);

    await store.update('b1', 'r1', fields({ displayName: 'nuevo r1' }));
    await store.update('b1', 'r2', fields({ displayName: 'nuevo r2' }));
    assert.equal(store.pending().length, 2);

    let calls = 0;
    source.updateFailure = () => {
      calls += 1;
      return calls === 2 ? new SourceError('network', 'sin conexión') : null;
    };
    const result = await store.sync(book, source);
    assert.equal(result.error?.kind, 'network');
    assert.equal(result.pushed, 1);
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'nuevo r1');
    assert.equal(source.contacts.get('r2')!.fields.displayName, 'viejo r2');
    assert.equal(store.pending().length, 1);
    const remaining = store.pending()[0]!;
    assert.equal(remaining.kind, 'update');
    if (remaining.kind === 'update') assert.equal(remaining.remoteId, 'r2');

    source.updateFailure = undefined;
    const before = source.updateCalls;
    const second = await store.sync(book, source);
    assert.equal(second.error, null);
    assert.equal(source.updateCalls - before, 1);
    assert.equal(source.updateRemoteIds.at(-1), 'r2');
    assert.equal(store.pending().length, 0);
    assert.equal(source.contacts.get('r2')!.fields.displayName, 'nuevo r2');
  });

  it('criterio 5: muerte tras el create del servidor no deja duplicado', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    const book = bookOf(source);
    const newId = makeIds();
    const now = makeClock();
    const store = await ContactStore.open(dir, newId, now);
    const localId = await store.create('b1', fields({ displayName: 'Nuevo' }));
    assert.equal(store.contacts(['b1'])[0]!.remoteId, localId);

    source.afterCreate = () => {
      throw new SourceError('network', 'el proceso muere tras crear');
    };
    const result = await store.sync(book, source);
    assert.equal(result.error?.kind, 'network');
    assert.equal(source.createCalls, 1);
    assert.equal(source.contacts.size, 1);

    const reopened = await ContactStore.open(dir, newId, now);
    source.afterCreate = undefined;
    const second = await reopened.sync(book, source);
    assert.equal(second.error, null);
    assert.equal(source.createCalls, 1);
    assert.equal(source.contacts.size, 1);
    assert.equal(reopened.pending().length, 0);
    const contacts = reopened.contacts(['b1']);
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0]!.fields.displayName, 'Nuevo');
    assert.notEqual(contacts[0]!.remoteId, localId);
  });

  it('criterio 6: editar durante la bajada no se pierde y sube en la ronda siguiente', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ displayName: 'Servidor viejo' }), 'v1');
    const book = bookOf(source);
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    await store.sync(book, source);

    source.seed('r1', fields({ displayName: 'Servidor nuevo' }), 'v2');
    source.seed('r2', fields({ displayName: 'Otro' }), 'v1');
    source.onFetch = async () => {
      source.onFetch = undefined;
      await store.update('b1', 'r1', fields({ displayName: 'Servidor viejo', notes: 'Edición local' }));
    };
    const result = await store.sync(book, source);
    assert.equal(result.error, null);
    const visible = store.contacts(['b1']);
    assert.equal(visible.length, 2);
    assert.equal(visible.find((c) => c.remoteId === 'r1')!.fields.notes, 'Edición local');
    assert.equal(store.pending().length, 1);

    const second = await store.sync(book, source);
    assert.equal(second.error, null);
    assert.equal(second.pushed, 1);
    assert.equal(source.contacts.get('r1')!.fields.notes, 'Edición local');
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'Servidor nuevo');
    assert.equal(store.pending().length, 0);
    assert.equal(store.contacts(['b1']).find((c) => c.remoteId === 'r1')!.fields.notes, 'Edición local');
  });

  it('criterio 7: protocol en una operación no impide subir la siguiente', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ displayName: 'viejo r1' }), 'v1');
    source.seed('r2', fields({ displayName: 'viejo r2' }), 'v2');
    const book = bookOf(source);
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    await store.sync(book, source);

    await store.update('b1', 'r1', fields({ displayName: 'Local r1' }));
    await store.update('b1', 'r2', fields({ displayName: 'Local r2' }));
    let failed = false;
    source.updateFailure = (remoteId) => {
      if (remoteId === 'r1' && !failed) {
        failed = true;
        return new SourceError('protocol', 'respuesta inesperada');
      }
      return null;
    };
    const result = await store.sync(book, source);
    assert.equal(result.error, null);
    assert.equal(result.pushed, 1);
    assert.equal(source.contacts.get('r2')!.fields.displayName, 'Local r2');
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'viejo r1');
    assert.equal(store.pending().length, 1);
    const pendingOp = store.pending()[0]!;
    assert.equal(pendingOp.kind, 'update');
    if (pendingOp.kind === 'update') {
      assert.equal(pendingOp.remoteId, 'r1');
      assert.equal(pendingOp.attempts, 1);
      assert.notEqual(pendingOp.lastError, null);
    }

    const updatesBefore = source.updateCalls;
    const second = await store.sync(book, source);
    assert.equal(second.error, null);
    assert.equal(source.updateCalls, updatesBefore);
    assert.equal(store.pending().length, 1);

    await store.update('b1', 'r1', fields({ displayName: 'Local r1 bis' }));
    assert.equal(store.pending()[0]!.lastError, null);
    const third = await store.sync(book, source);
    assert.equal(third.error, null);
    assert.equal(third.pushed, 1);
    assert.equal(store.pending().length, 0);
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'Local r1 bis');
  });

  it('editar un alta pendiente la cambia y borrarla la anula', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const store = await ContactStore.open(dir, makeIds(), makeClock());
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    await store.update('b1', localId, fields({ displayName: 'B' }));
    assert.equal(store.pending().length, 1);
    assert.equal(store.pending()[0]!.kind, 'create');
    assert.equal(store.contacts(['b1'])[0]!.remoteId, localId);
    assert.equal(store.contacts(['b1'])[0]!.fields.displayName, 'B');

    await store.remove('b1', localId);
    assert.equal(store.pending().length, 0);
    assert.equal(store.contacts(['b1']).length, 0);
  });

  it('aparta ficheros dañados y avisa si la cola está dañada', async (t) => {
    const dir = await makeTempDir();
    t.after(() => rm(dir, { recursive: true, force: true }));
    const source = new FakeSource();
    source.seed('r1', fields({ displayName: 'Ana' }), 'v1');
    const book = bookOf(source);
    const newId = makeIds();
    const now = makeClock();
    const store = await ContactStore.open(dir, newId, now);
    await store.sync(book, source);

    await writeFile(join(dir, 'books', 'b1.json'), '{ roto', 'utf8');
    await writeFile(join(dir, 'outbox.json'), 'no es json', 'utf8');
    let warned = false;
    const originalWarn = console.warn;
    console.warn = () => {
      warned = true;
    };
    let reopened: ContactStore;
    try {
      reopened = await ContactStore.open(dir, newId, now);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(warned, true);
    const bookFiles = await readdir(join(dir, 'books'));
    assert.ok(bookFiles.some((name) => name.endsWith('.dañado')));
    assert.equal(reopened.contacts(['b1']).length, 0);

    const result = await reopened.sync(book, source);
    assert.equal(result.error, null);
    assert.equal(reopened.contacts(['b1']).length, 1);
  });
});

/** Almacén en una carpeta temporal, con la libreta ya bajada. */
async function setup(t: TestContext, seed: Record<string, ContactFields> = {}) {
  const dir = await makeTempDir();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = new FakeSource();
  for (const [remoteId, contactFields] of Object.entries(seed)) source.seed(remoteId, contactFields);
  const book = bookOf(source);
  const newId = makeIds();
  const now = makeClock();
  const open = () => ContactStore.open(dir, newId, now);
  const store = await open();
  await store.sync(book, source);
  return { dir, source, book, store, open };
}

/** Simula que el proceso muere: fallan la escritura que cumpla `dies` y todas las siguientes. */
function killWrites(t: TestContext, dies: (file: string, count: number) => boolean): () => boolean {
  let count = 0;
  let dead = false;
  setWriteProbe((file) => {
    count += 1;
    dead ||= dies(file, count);
    if (dead) throw new Error('muerte simulada');
  });
  t.after(() => setWriteProbe(null));
  return () => dead;
}

async function silencingWarn<T>(task: () => Promise<T>): Promise<{ value: T; warnings: number }> {
  const originalWarn = console.warn;
  let warnings = 0;
  console.warn = () => {
    warnings += 1;
  };
  try {
    return { value: await task(), warnings };
  } finally {
    console.warn = originalWarn;
  }
}

function serverValues(source: FakeSource, name: 'displayName' | 'notes'): string[] {
  return [...source.contacts.values()].map((contact) => contact.fields[name]).sort();
}

const lost = () => {
  throw new SourceError('network', 'respuesta perdida');
};

describe('ContactStore: cortes, concurrencia y errores', () => {
  it('muerte entre guardar el alta en la copia local y quitarla de la cola', async (t) => {
    const { source, book, store, open } = await setup(t);
    await store.create('b1', fields({ displayName: 'Nuevo' }));
    let saved = false;
    killWrites(t, (file) => {
      const dies = saved && file.endsWith('outbox.json');
      saved ||= file.endsWith('b1.json');
      return dies;
    });
    await assert.rejects(store.sync(book, source));
    setWriteProbe(null);
    const reopened = await open();
    await reopened.sync(book, source);
    assert.equal(source.createCalls, 1);
    assert.equal(reopened.contacts(['b1']).length, 1);
    assert.equal(reopened.pending().length, 0);
  });

  it('muerte al guardar un conflicto no pierde la edición', async (t) => {
    const { source, book, store, open } = await setup(t, { r1: fields({ displayName: 'Original' }) });
    await store.update('b1', 'r1', fields({ displayName: 'Local' }));
    source.seed('r1', fields({ displayName: 'Servidor' }));
    killWrites(t, (file) => file.endsWith('conflicts.json'));
    await assert.rejects(store.sync(book, source));
    setWriteProbe(null);
    const reopened = await open();
    await reopened.sync(book, source);
    assert.deepEqual(reopened.conflicts().map((c) => c.localFields.displayName), ['Local']);
  });

  it('dos ediciones con un alta en vuelo que falla: gana la última', async (t) => {
    const { source, book, store } = await setup(t);
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    source.onCreate = async () => {
      await store.update('b1', localId, fields({ displayName: 'B' }));
    };
    source.createFailure = () => new SourceError('network', 'sin conexión');
    await store.sync(book, source);
    source.onCreate = undefined;
    source.createFailure = undefined;
    await store.update('b1', localId, fields({ displayName: 'C' }));
    assert.equal(store.pending().length, 1);
    await store.sync(book, source);
    await store.sync(book, source);
    assert.deepEqual(serverValues(source, 'displayName'), ['C']);
    assert.equal(store.pending().length, 0);
  });

  it('alta sin respuesta y editada antes de reintentar: no se duplica', async (t) => {
    const { source, book, store } = await setup(t);
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    source.afterCreate = lost;
    await store.sync(book, source);
    source.afterCreate = undefined;
    await store.update('b1', localId, fields({ displayName: 'B' }));
    await store.sync(book, source);
    await store.sync(book, source);
    assert.equal(source.createCalls, 1);
    assert.deepEqual(serverValues(source, 'displayName'), ['B']);
    assert.equal(store.pending().length, 0);
  });

  it('un contacto igual que ya estaba antes de enviar el alta no la da por hecha', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'Ana' }) });
    await store.create('b1', fields({ displayName: 'Ana' }));
    source.createFailure = () => new SourceError('network', 'sin conexión');
    await store.sync(book, source);
    source.createFailure = undefined;
    await store.sync(book, source);
    assert.deepEqual(serverValues(source, 'displayName'), ['Ana', 'Ana']);
  });

  it('la salvaguarda de lista vacía cuenta la copia local, no lo visible', async (t) => {
    const seed = Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`r${i}`, fields({ displayName: `C${i}` })]));
    const { source, book, store } = await setup(t, seed);
    source.contacts.clear();
    // El borrado entra con la ronda ya en la bajada y sigue pendiente.
    const listVersions = source.listVersions.bind(source);
    source.listVersions = async () => {
      await store.remove('b1', 'r1');
      return listVersions();
    };
    const result = await store.sync(book, source);
    assert.equal(result.error?.kind, 'protocol');
    assert.equal(store.contacts(['b1']).length, 5);
  });

  it('criterio 9: campo distinto durante la bajada de una versión nueva, quedan los dos', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'Ana' }) });
    source.seed('r1', fields({ displayName: 'Ana', company: 'Servidor' }));
    source.onFetch = async () => {
      source.onFetch = undefined;
      await store.update('b1', 'r1', fields({ displayName: 'Ana', notes: 'Local' }));
    };
    await store.sync(book, source);
    const result = await store.sync(book, source);
    assert.equal(result.conflicts, 0);
    const server = source.contacts.get('r1')!.fields;
    assert.deepEqual([server.company, server.notes], ['Servidor', 'Local']);
  });

  it('criterio 9: mismo campo durante la bajada de una versión nueva, conflicto', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'Ana' }) });
    source.seed('r1', fields({ displayName: 'Servidor' }));
    source.onFetch = async () => {
      source.onFetch = undefined;
      await store.update('b1', 'r1', fields({ displayName: 'Local' }));
    };
    await store.sync(book, source);
    const result = await store.sync(book, source);
    assert.equal(result.conflicts, 1);
    assert.equal(source.updateCalls, 0);
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'Servidor');
    assert.equal(store.conflicts()[0]!.localFields.displayName, 'Local');
    assert.equal(store.pending().length, 0);
  });

  it('el alta se reconoce tras pasar los campos por storedFields', async (t) => {
    const { source, book, store } = await setup(t);
    source.normalize = (f) => ({ ...structuredClone(f), nickname: '' });
    await store.create('b1', fields({ displayName: 'A', nickname: 'no se guarda' }));
    source.afterCreate = lost;
    await store.sync(book, source);
    source.afterCreate = undefined;
    await store.sync(book, source);
    assert.equal(source.createCalls, 1);
    assert.equal(source.contacts.size, 1);
  });

  it('una edición ya aplicada se reconoce tras pasar los campos por storedFields', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
    source.normalize = (f) => ({ ...structuredClone(f), nickname: '' });
    const edited = fields({ displayName: 'B', nickname: 'no se guarda' });
    await store.update('b1', 'r1', edited);
    source.seed('r1', fields({ displayName: 'B' }));
    const result = await store.sync(book, source);
    assert.equal(result.conflicts, 0);
    assert.equal(store.pending().length, 0);
  });

  it('edición que falla con protocol y otra hecha en vuelo: se funden y sube la última', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
    await store.update('b1', 'r1', fields({ displayName: 'B' }));
    source.onUpdate = async () => {
      source.onUpdate = undefined;
      await store.update('b1', 'r1', fields({ displayName: 'C' }));
    };
    source.updateFailure = (_id, call) => (call === 1 ? new SourceError('protocol', 'rara') : null);
    await store.sync(book, source);
    assert.equal(store.pending().length, 1);
    await store.sync(book, source);
    assert.equal(source.contacts.get('r1')!.fields.displayName, 'C');
    assert.equal(store.pending().length, 0);
  });

  it('alta que falla con protocol con una edición en vuelo: no se envía el localId', async (t) => {
    const { source, book, store } = await setup(t);
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    source.onCreate = async () => {
      await store.update('b1', localId, fields({ displayName: 'B' }));
    };
    source.createFailure = () => new SourceError('protocol', 'rara');
    await store.sync(book, source);
    source.onCreate = undefined;
    await store.sync(book, source);
    assert.deepEqual(source.updateRemoteIds, []);
    assert.equal(store.pending().length, 1);
    assert.equal(store.contacts(['b1'])[0]!.fields.displayName, 'B');
  });

  for (const moment of ['bajada', 'subida'] as const) {
    it(`removeBook espera a la ronda en curso (durante la ${moment})`, async (t) => {
      const { source, book, store, open } = await setup(t, { r1: fields({ displayName: 'A' }) });
      let removal: Promise<void> | undefined;
      const remove = async () => {
        removal ??= store.removeBook('b1');
        await new Promise((resolve) => setImmediate(resolve));
      };
      if (moment === 'bajada') {
        source.seed('r1', fields({ displayName: 'B' }));
        source.onFetch = remove;
      } else {
        await store.update('b1', 'r1', fields({ displayName: 'B' }));
        source.onUpdate = remove;
      }
      await store.sync(book, source);
      await removal;
      assert.equal(store.contacts(['b1']).length, 0);
      assert.equal((await open()).contacts(['b1']).length, 0);
    });
  }

  it('borrar un alta con intentos previos la borra también del servidor', async (t) => {
    const { source, book, store } = await setup(t);
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    source.afterCreate = lost;
    await store.sync(book, source);
    source.afterCreate = undefined;
    await store.remove('b1', localId);
    assert.equal(store.contacts(['b1']).length, 0);
    await store.sync(book, source);
    await store.sync(book, source);
    assert.equal(source.contacts.size, 0);
    assert.equal(store.contacts(['b1']).length, 0);
    assert.equal(store.pending().length, 0);
  });

  it('borrar un alta que falló y no está en el servidor vacía la cola sin crearla', async (t) => {
    const { source, book, store } = await setup(t);
    const localId = await store.create('b1', fields({ displayName: 'A' }));
    source.createFailure = () => new SourceError('protocol', 'rara');
    await store.sync(book, source);
    source.createFailure = undefined;
    await store.remove('b1', localId);
    await store.sync(book, source);
    assert.equal(source.createCalls, 1);
    assert.equal(store.pending().length, 0);
  });

  for (const kind of ['conflict', 'notFound'] as const) {
    it(`${kind} en un alta no bloquea la cola`, async (t) => {
      const { source, book, store } = await setup(t);
      await store.create('b1', fields({ displayName: 'mala' }));
      await store.create('b1', fields({ displayName: 'buena' }));
      source.createFailure = (f) => (f.displayName === 'mala' ? new SourceError(kind, 'rechazada') : null);
      const result = await store.sync(book, source);
      assert.equal(result.error, null);
      assert.deepEqual(serverValues(source, 'displayName'), ['buena']);
      assert.equal(store.pending()[0]!.lastError, 'rechazada');
    });
  }

  it('un conflicts.json con entradas inválidas se aparta entero y se avisa', async (t) => {
    const { dir, open } = await setup(t);
    await writeFile(join(dir, 'conflicts.json'), '[{"id":"roto"}]', 'utf8');
    const { value, warnings } = await silencingWarn(open);
    assert.equal(value.conflicts().length, 0);
    assert.equal(warnings, 1);
    assert.ok((await readdir(dir)).some((name) => name.startsWith('conflicts.json.') && name.endsWith('.dañado')));
  });

  it('dos daños seguidos dejan dos ficheros apartados', async (t) => {
    const { dir, open } = await setup(t);
    for (const content of ['roto 1', 'roto 2']) {
      await writeFile(join(dir, 'outbox.json'), content, 'utf8');
      await silencingWarn(open);
    }
    assert.equal((await readdir(dir)).filter((name) => name.endsWith('.dañado')).length, 2);
  });

  for (const downloaded of [true, false]) {
    it(`reaplicar un conflicto de un contacto borrado en el servidor crea un alta (${downloaded ? 'ya' : 'aún no'} bajado el borrado)`, async (t) => {
      const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
      await store.update('b1', 'r1', fields({ displayName: 'Local' }));
      source.seed('r1', fields({ displayName: 'Servidor' }));
      await store.sync(book, source);
      source.contacts.delete('r1');
      if (downloaded) await store.sync(book, source);
      await store.reapplyConflict(store.conflicts()[0]!.id);
      await store.sync(book, source);
      await store.sync(book, source);
      assert.deepEqual(serverValues(source, 'displayName'), ['Local']);
      assert.equal(store.conflicts().length, 0);
      assert.equal(store.pending().length, 0);
    });
  }
});

const mobile = (value: string) => ({ value, kind: 'mobile' as const, label: null });
const onlyFirstPhone = (f: ContactFields): ContactFields => ({ ...structuredClone(f), phones: f.phones.slice(0, 1) });

describe('ContactStore: lo que se envía y lo que se rechaza', () => {
  it('update envía los campos en crudo, no los que guardaría el servicio', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ phones: [mobile('1')] }) });
    source.normalize = onlyFirstPhone;
    await store.update('b1', 'r1', fields({ phones: [mobile('1'), mobile('2')] }));
    await store.sync(book, source);
    assert.deepEqual(source.sentUpdates[0]!.phones, [mobile('1'), mobile('2')]);
  });

  it('lo que no cabe, añadido a un alta sin respuesta, también llega a la fuente', async (t) => {
    const { source, book, store } = await setup(t);
    source.normalize = onlyFirstPhone;
    const localId = await store.create('b1', fields({ phones: [mobile('1')] }));
    source.afterCreate = lost;
    await store.sync(book, source);
    source.afterCreate = undefined;
    await store.update('b1', localId, fields({ phones: [mobile('1'), mobile('2')] }));
    await store.sync(book, source);
    await store.sync(book, source);
    assert.deepEqual(source.sentUpdates[0]?.phones, [mobile('1'), mobile('2')]);
  });

  for (const onServer of [true, false]) {
    it(`edición sin copia local (${onServer ? 'libreta dañada' : 'borrado en el servidor'}): conflicto sin llamar a update`, async (t) => {
      const { dir, source, book, store, open } = await setup(t, { r1: fields({ displayName: 'A' }) });
      await store.update('b1', 'r1', fields({ displayName: 'Local' }));
      await writeFile(join(dir, 'books', 'b1.json'), '{ roto', 'utf8');
      if (!onServer) source.contacts.delete('r1');
      const reopened = await open();
      const result = await reopened.sync(book, source);
      assert.equal(source.updateCalls, 0);
      assert.equal(result.conflicts, 1);
      assert.equal(reopened.pending().length, 0);
      assert.deepEqual(reopened.contacts(['b1']).map((c) => c.fields.displayName), onServer ? ['A'] : []);
    });
  }

  for (const [name, next] of [['otra edición', 'C'], ['vuelta atrás', 'A']] as const) {
    for (const downloaded of [false, true]) {
      it(`respuesta perdida y ${name}: sin conflicto (${downloaded ? 'ya' : 'sin'} bajada)`, async (t) => {
        const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
        await store.update('b1', 'r1', fields({ displayName: 'B' }));
        const update = source.update.bind(source);
        source.update = async (...args) => {
          await update(...args);
          throw new SourceError(downloaded ? 'protocol' : 'network', 'respuesta perdida');
        };
        await store.sync(book, source);
        source.update = update;
        await store.update('b1', 'r1', fields({ displayName: next }));
        const result = await store.sync(book, source);
        assert.equal(result.conflicts, 0);
        assert.equal(source.contacts.get('r1')!.fields.displayName, next);
        assert.equal(store.pending().length, 0);
      });
    }
  }

  it('un rechazo por algo que no cabe no convierte lo enviado en base', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ phones: [mobile('1')] }) });
    source.normalize = onlyFirstPhone;
    await store.update('b1', 'r1', fields({ phones: [mobile('1'), mobile('2')] }));
    source.updateFailure = () => new SourceError('protocol', 'no cabe');
    await store.sync(book, source);
    await store.update('b1', 'r1', fields({ phones: [mobile('1'), mobile('2')], notes: 'n' }));
    await store.sync(book, source);
    assert.deepEqual(source.sentUpdates.at(-1)!.phones, [mobile('1'), mobile('2')]);
  });

  it('conflict a mitad de una escritura en dos pasos: relee y reintenta en la misma ronda', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
    await store.update('b1', 'r1', fields({ displayName: 'B', notes: 'n' }));
    source.onUpdate = async () => {
      source.onUpdate = undefined;
      source.seed('r1', fields({ displayName: 'B' }));
    };
    const result = await store.sync(book, source);
    assert.equal(result.conflicts, 0);
    assert.equal(result.pushed, 1);
    assert.equal(source.updateCalls, 2);
    assert.equal(source.contacts.get('r1')!.fields.notes, 'n');
    assert.equal(store.pending().length, 0);
  });

  it('un segundo conflict seguido es un conflicto, sin más reintentos', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
    await store.update('b1', 'r1', fields({ displayName: 'B' }));
    source.updateFailure = () => new SourceError('conflict', 'otra vez');
    const result = await store.sync(book, source);
    assert.equal(source.updateCalls, 2);
    assert.equal(result.conflicts, 1);
    assert.equal(store.pending().length, 0);
  });

  it('reaplicar un conflicto conserva lo que el servidor cambió en otros campos', async (t) => {
    const { source, book, store, open } = await setup(t, { r1: fields({ displayName: 'A' }) });
    await store.update('b1', 'r1', fields({ displayName: 'Local' }));
    source.seed('r1', fields({ displayName: 'Servidor', company: 'ACME' }));
    await store.sync(book, source);
    const reopened = await open();
    assert.equal(reopened.conflicts()[0]!.base.displayName, 'A');
    await reopened.reapplyConflict(reopened.conflicts()[0]!.id);
    await reopened.sync(book, source);
    const server = source.contacts.get('r1')!.fields;
    assert.deepEqual([server.displayName, server.company], ['Local', 'ACME']);
  });

  for (const kind of ['forbidden', 'protocol'] as const) {
    it(`borrado rechazado con ${kind}: se descarta, vuelve a verse y el error va en el resultado`, async (t) => {
      const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
      await store.remove('b1', 'r1');
      source.removeFailure = new SourceError(kind, 'no se puede');
      const result = await store.sync(book, source);
      assert.equal(result.error?.kind, kind);
      assert.equal(store.pending().length, 0);
      assert.equal(store.contacts(['b1']).length, 1);
    });
  }

  it('un contacto listado que fetch no devuelve conserva su copia local', async (t) => {
    const { source, book, store } = await setup(t, { r1: fields({ displayName: 'A' }) });
    source.seed('r1', fields({ displayName: 'B' }));
    source.fetch = () => Promise.resolve([]);
    const result = await store.sync(book, source);
    assert.equal(result.changed, 0);
    assert.deepEqual(store.contacts(['b1']).map((c) => c.fields.displayName), ['A']);
  });
});

interface Scenario {
  name: string;
  seed: Record<string, ContactFields>;
  /** Cambio del usuario (y del servidor, si hace falta) antes de sincronizar. */
  act(store: ContactStore, source: FakeSource): Promise<void>;
  /** `done` indica si el cambio del usuario llegó a confirmarse antes de la muerte. */
  check(store: ContactStore, source: FakeSource, done: boolean): void;
}

const ana = fields({ displayName: 'Ana' });

const SCENARIOS: Scenario[] = [
  {
    name: 'create',
    seed: {},
    act: async (store) => {
      await store.create('b1', fields({ displayName: 'Nuevo' }));
    },
    check: (_store, source, done) => assert.deepEqual(serverValues(source, 'displayName'), done ? ['Nuevo'] : []),
  },
  {
    name: 'create editado en vuelo',
    seed: {},
    act: async (store, source) => {
      const localId = await store.create('b1', fields({ displayName: 'Nuevo' }));
      source.onCreate = async () => {
        source.onCreate = undefined;
        await store.update('b1', localId, fields({ displayName: 'Nuevo', notes: 'nota' }));
      };
    },
    check: (_store, source, done) => {
      assert.deepEqual(serverValues(source, 'displayName'), done ? ['Nuevo'] : []);
    },
  },
  {
    name: 'update',
    seed: { r1: ana },
    act: (store) => store.update('b1', 'r1', fields({ displayName: 'Ana', notes: 'nota' })),
    check: (store, source, done) => {
      assert.deepEqual(serverValues(source, 'notes'), [done ? 'nota' : '']);
      assert.equal(store.conflicts().length, 0);
    },
  },
  {
    name: 'delete',
    seed: { r1: ana },
    act: (store) => store.remove('b1', 'r1'),
    check: (_store, source, done) => assert.equal(source.contacts.size, done ? 0 : 1),
  },
  {
    name: 'update y delete en vuelo',
    seed: { r1: ana },
    act: async (store, source) => {
      await store.update('b1', 'r1', fields({ displayName: 'Ana', notes: 'nota' }));
      source.onUpdate = async () => {
        source.onUpdate = undefined;
        await store.remove('b1', 'r1');
      };
    },
    check: () => {},
  },
  {
    name: 'conflicto',
    seed: { r1: ana },
    act: async (store, source) => {
      await store.update('b1', 'r1', fields({ displayName: 'Local' }));
      source.seed('r1', fields({ displayName: 'Servidor' }));
    },
    check: (store, source, done) => {
      assert.deepEqual(serverValues(source, 'displayName'), [done ? 'Servidor' : 'Ana']);
      assert.equal(store.conflicts().length, done ? 1 : 0);
    },
  },
];

describe('criterio 8: muerte en cada escritura', () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, async (t) => {
      let died = true;
      for (let n = 1; died; n += 1) {
        const { source, book, store, open } = await setup(t, scenario.seed);
        const isDead = killWrites(t, (_file, count) => count === n);
        let done = false;
        try {
          await scenario.act(store, source);
          done = true;
          await store.sync(book, source);
          await store.sync(book, source);
        } catch (error) {
          assert.match(String(error), /muerte simulada/);
        }
        died = isDead();
        setWriteProbe(null);
        source.onCreate = undefined;
        source.onUpdate = undefined;
        const reopened = await open();
        await reopened.sync(book, source);
        await reopened.sync(book, source);
        assert.equal(reopened.pending().length, 0, `cola no vacía (escritura ${n})`);
        assert.equal(reopened.contacts(['b1']).length, source.contacts.size, `copia local (escritura ${n})`);
        scenario.check(reopened, source, done);
      }
    });
  }
});
