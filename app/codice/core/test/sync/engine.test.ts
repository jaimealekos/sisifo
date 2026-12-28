import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncEngine } from '../../src/sync/engine.ts';
import type { Clock, SyncEngine, SyncEngineConfig, SyncEvent, SyncLogEntry } from '../../src/types.ts';
import { NetworkError, ServerError, VaultUnavailableError } from '../../src/errors.ts';
import { MemoryVaultFs } from '../support/memory-fs.ts';
import { MemoryIndexStore } from '../support/memory-index.ts';
import { MemoryServer } from '../support/memory-server.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);
const text = (data: Uint8Array): string => decoder.decode(data);

interface Client {
  fs: MemoryVaultFs;
  index: MemoryIndexStore;
  engine: SyncEngine;
  events: SyncEvent[];
}

function makeClient(
  server: MemoryServer,
  files: Record<string, string | Uint8Array> = {},
  device = 'A',
  config: Partial<SyncEngineConfig> = {},
  clock?: Clock,
): Client {
  const fs = new MemoryVaultFs(files);
  const index = new MemoryIndexStore();
  const engine = createSyncEngine({ fs, index, transport: server, config: { deviceName: device, ...config }, clock });
  const events: SyncEvent[] = [];
  engine.on((event) => events.push(event));
  return { fs, index, engine, events };
}

async function allContents(fs: MemoryVaultFs): Promise<string[]> {
  const contents: string[] = [];
  for (const path of fs.files.keys()) {
    if (path.startsWith('.trash/')) continue;
    contents.push(text(await fs.read(path)));
  }
  return contents;
}

function conflictPathOf(fs: MemoryVaultFs): string | undefined {
  return [...fs.files.keys()].find((path) => path.includes('conflicto'));
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

class FakeClock implements Clock {
  time = 0;
  private readonly timers = new Map<number, { at: number; fn: () => void }>();
  private nextId = 1;

  now(): number {
    return this.time;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.set(id, { at: this.time + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  advance(ms: number): void {
    this.time += ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= this.time)
        .sort((a, b) => a[1].at - b[1].at);
      const next = due[0];
      if (next === undefined) break;
      this.timers.delete(next[0]);
      next[1].fn();
    }
  }
}

describe('core-engine: criterio de aceptación', () => {
  it('1. A crea y B recibe el contenido; el servidor tiene versión 1', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'hola' }, 'A');
    const b = makeClient(server, {}, 'B');

    await a.engine.syncNow();
    await b.engine.syncNow();

    assert.equal(text(await b.fs.read('Nota.md')), 'hola');
    assert.equal(server.fileByPath('Nota.md')?.version, 1);
  });

  it('2. A edita y B recibe la edición sin conflictos', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'uno' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.write('Nota.md', bytes('dos'));
    await a.engine.syncNow();
    await b.engine.syncNow();

    assert.equal(text(await b.fs.read('Nota.md')), 'dos');
    assert.equal(b.events.filter((event) => event.type === 'conflict').length, 0);
  });

  it('3. ediciones en líneas distintas se fusionan en ambos', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'linea1\nlinea2' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.write('Nota.md', bytes('A1\nlinea2'));
    await a.engine.syncNow();
    await b.fs.write('Nota.md', bytes('linea1\nB2'));
    await b.engine.syncNow();
    await a.engine.syncNow();

    assert.equal(text(await a.fs.read('Nota.md')), 'A1\nB2');
    assert.equal(text(await b.fs.read('Nota.md')), 'A1\nB2');
    assert.equal(server.fileByPath('Nota.md')?.version, 3);
  });

  it('4. misma línea con valores distintos: copia de conflicto en B y luego en A', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'linea1\nlinea2' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.write('Nota.md', bytes('A1\nlinea2'));
    await a.engine.syncNow();
    await b.fs.write('Nota.md', bytes('B1\nlinea2'));
    await b.engine.syncNow();

    assert.equal(text(await b.fs.read('Nota.md')), 'A1\nlinea2');
    const bConflict = conflictPathOf(b.fs);
    assert.ok(bConflict);
    assert.equal(text(await b.fs.read(bConflict)), 'B1\nlinea2');

    await a.engine.syncNow();
    assert.equal(text(await a.fs.read('Nota.md')), 'A1\nlinea2');
    const aConflict = conflictPathOf(a.fs);
    assert.ok(aConflict);
    assert.equal(text(await a.fs.read(aConflict)), 'B1\nlinea2');
  });

  it('5. renombrar envía un PUT con el mismo id y B mueve el fichero', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'a/Nota.md': 'hola' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();
    const id = server.fileByPath('a/Nota.md')?.id;
    assert.ok(id);

    await a.fs.move('a/Nota.md', 'b/Nota.md');
    await a.engine.syncNow();

    const moved = server.fileByPath('b/Nota.md');
    assert.ok(moved);
    assert.equal(moved.id, id);
    assert.equal(server.fileByPath('a/Nota.md'), undefined);

    await b.engine.syncNow();
    assert.equal(await b.fs.stat('a/Nota.md'), null);
    assert.equal(text(await b.fs.read('b/Nota.md')), 'hola');
  });

  it('6. borrado remoto va a .trash; y una edición local resucita la nota', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'hola' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.trash('Nota.md');
    await a.engine.syncNow();
    await b.engine.syncNow();
    assert.equal(await b.fs.stat('Nota.md'), null);
    assert.ok(await b.fs.stat('.trash/Nota.md'));

    const server2 = new MemoryServer();
    const a2 = makeClient(server2, { 'Nota.md': 'hola' }, 'A');
    const b2 = makeClient(server2, {}, 'B');
    await a2.engine.syncNow();
    await b2.engine.syncNow();
    await a2.fs.trash('Nota.md');
    await a2.engine.syncNow();
    await b2.fs.write('Nota.md', bytes('editado por B'));
    await b2.engine.syncNow();
    await a2.engine.syncNow();

    assert.equal(text(await a2.fs.read('Nota.md')), 'editado por B');
    assert.equal(text(await b2.fs.read('Nota.md')), 'editado por B');
  });

  it('7. la misma nota diaria creada en dos sitios no pierde contenido', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Diario/2026-10-05.md': 'contenido A' }, 'A');
    const b = makeClient(server, { 'Diario/2026-10-05.md': 'contenido B' }, 'B');

    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    for (const client of [a, b]) {
      const contents = await allContents(client.fs);
      assert.ok(contents.includes('contenido A'));
      assert.ok(contents.includes('contenido B'));
    }
  });

  it('8. borrado masivo: bloquea, avisa y tras confirmar borra', async () => {
    const server = new MemoryServer();
    const files: Record<string, string> = {};
    for (let i = 0; i < 25; i += 1) files[`n${i}.md`] = `c${i}`;
    const a = makeClient(server, files, 'A');
    await a.engine.syncNow();
    assert.equal(server.livePaths().length, 25);

    for (const path of Object.keys(files)) await a.fs.trash(path);
    const report = await a.engine.syncNow();

    assert.equal(report.deletesBlocked, 25);
    assert.equal(server.livePaths().length, 25);
    assert.equal(a.engine.status, 'blocked');
    const mass = a.events.filter((event) => event.type === 'mass-delete');
    assert.equal(mass.length, 1);
    assert.equal(mass[0]?.paths.length, 25);

    a.engine.confirmDeletes();
    await a.engine.syncNow();
    assert.equal(server.livePaths().length, 0);
  });

  it('9. vault vacío con índice lleno o inaccesible rechaza sin hablar con el servidor', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({}, () => 1000);
    const index = new MemoryIndexStore();
    index.seed({ cursor: 0, entries: [{ id: 'x', path: 'Nota.md', version: 1, hash: 'h', size: 1, mtime: 1 }] });
    const engine = createSyncEngine({ fs, index, transport: server });

    await assert.rejects(engine.syncNow(), VaultUnavailableError);
    assert.equal(engine.status, 'error');
    assert.equal(server.head, 0);

    fs.available = false;
    await assert.rejects(engine.syncNow(), VaultUnavailableError);
    await engine.stop();
  });

  it('10. idempotencia: respuesta perdida y reintento con el mismo opId', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    const a = makeClient(server, { 'Nota.md': 'hola' }, 'A', {}, clock);
    server.loseNextResponse = true;

    await assert.rejects(a.engine.syncNow(), NetworkError);
    assert.equal(a.engine.status, 'offline');
    assert.equal(server.fileByPath('Nota.md')?.version, 1);

    await a.engine.syncNow();
    assert.equal(server.fileByPath('Nota.md')?.version, 1);
  });

  it('11. eco: el pull siguiente no reescribe el fichero local', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'hola' }, 'A');
    await a.engine.syncNow();

    let writes = 0;
    const originalWrite = a.fs.write.bind(a.fs);
    a.fs.write = async (path: string, data: Uint8Array) => {
      writes += 1;
      return originalWrite(path, data);
    };

    await a.engine.syncNow();
    assert.equal(writes, 0);
  });

  it('12. cambio local entre lectura y escritura: no escribe y fusiona en el siguiente ciclo', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'Nota.md': 'linea1\nlinea2' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.fs.write('Nota.md', bytes('A1\nlinea2'));
    await a.engine.syncNow();
    await b.fs.write('Nota.md', bytes('linea1\nB2'));

    const originalRead = b.fs.read.bind(b.fs);
    let mutated = false;
    b.fs.read = async (path: string): Promise<Uint8Array> => {
      const data = await originalRead(path);
      if (!mutated && path === 'Nota.md') {
        // El usuario vuelve a guardar después de la lectura y antes de la escritura.
        mutated = true;
        const file = b.fs.files.get(path);
        b.fs.files.set(path, { data: bytes('linea1\nB3'), mtime: (file?.mtime ?? 0) + 100 });
      }
      return data;
    };

    await b.engine.syncNow();
    // Si la guarda no existiera, el motor habría escrito la fusión de B2 ('A1\nB2').
    assert.equal(text(await b.fs.read('Nota.md')), 'A1\nB3');
  });

  it('13. fichero binario cambiado en ambos lados: copia de conflicto, nunca fusión', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'foto.png': new Uint8Array([1, 2, 3]) }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.write('foto.png', new Uint8Array([9, 9, 9]));
    await a.engine.syncNow();
    await b.fs.write('foto.png', new Uint8Array([7, 7, 7]));
    await b.engine.syncNow();

    assert.deepEqual([...(await b.fs.read('foto.png'))], [9, 9, 9]);
    const conflictPath = conflictPathOf(b.fs);
    assert.ok(conflictPath);
    assert.deepEqual([...(await b.fs.read(conflictPath))], [7, 7, 7]);
  });

  it('14. .codice/icons.json se fusiona por claves', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { '.codice/icons.json': '{"a":1}' }, 'A');
    const b = makeClient(server, {}, 'B');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await a.fs.write('.codice/icons.json', bytes('{"a":1,"b":2}'));
    await a.engine.syncNow();
    await b.fs.write('.codice/icons.json', bytes('{"a":1,"c":3}'));
    await b.engine.syncNow();

    assert.deepEqual(JSON.parse(text(await b.fs.read('.codice/icons.json'))), { a: 1, b: 2, c: 3 });
  });

  it('15. X.md y x.md con ids distintos: ambos contenidos sobreviven', async () => {
    const server = new MemoryServer();
    const a = makeClient(server, { 'x.md': 'contenido A' }, 'A');
    const b = makeClient(server, { 'X.md': 'contenido B' }, 'B');

    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    for (const client of [a, b]) {
      const contents = await allContents(client.fs);
      assert.ok(contents.includes('contenido A'));
      assert.ok(contents.includes('contenido B'));
    }
  });

  it('16. planificación con reloj falso: debounce, onHead y reintentos', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' });
    const index = new MemoryIndexStore();
    const engine = createSyncEngine({
      fs,
      index,
      transport: server,
      clock,
      config: { pushDebounceMs: 1500, pullDebounceMs: 300, pollIntervalMs: 60000 },
    });
    let cycles = 0;
    const originalGetChanges = server.getChanges.bind(server);
    server.getChanges = async (since: number, limit?: number) => {
      cycles += 1;
      return originalGetChanges(since, limit);
    };

    engine.notifyLocalChange();
    clock.advance(1000);
    engine.notifyLocalChange();
    clock.advance(1000);
    engine.notifyLocalChange();
    clock.advance(1000);
    await settle();
    assert.equal(cycles, 0);
    clock.advance(500);
    await settle();
    assert.equal(cycles, 1);

    await engine.start();
    await settle();
    const afterStart = cycles;
    server.emitHead(server.head + 1);
    clock.advance(299);
    await settle();
    assert.equal(cycles, afterStart);
    clock.advance(1);
    await settle();
    assert.equal(cycles, afterStart + 1);
    await engine.stop();

    const retryClock = new FakeClock();
    const retryServer = new MemoryServer();
    const retryFs = new MemoryVaultFs({ 'Nota.md': 'hola' });
    const retryEngine = createSyncEngine({
      fs: retryFs,
      index: new MemoryIndexStore(),
      transport: retryServer,
      clock: retryClock,
      config: { retryBaseMs: 2000, retryMaxMs: 60000 },
    });
    let calls = 0;
    retryServer.getChanges = async () => {
      calls += 1;
      throw new NetworkError('caído');
    };
    await assert.rejects(retryEngine.syncNow());
    assert.equal(retryEngine.status, 'offline');
    assert.equal(calls, 1);
    retryClock.advance(1999);
    await settle();
    assert.equal(calls, 1);
    retryClock.advance(1);
    await settle();
    assert.equal(calls, 2);
    retryClock.advance(3999);
    await settle();
    assert.equal(calls, 2);
    retryClock.advance(1);
    await settle();
    assert.equal(calls, 3);

    retryServer.getChanges = originalGetChanges;
    await retryEngine.syncNow();
    assert.equal(retryEngine.status, 'idle');
  });

  it('17. stop espera al ciclo en curso y no programa más', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' });
    const engine = createSyncEngine({
      fs,
      index: new MemoryIndexStore(),
      transport: server,
      clock,
      config: { pollIntervalMs: 1000 },
    });
    let cycles = 0;
    const originalGetChanges = server.getChanges.bind(server);
    server.getChanges = async (since: number, limit?: number) => {
      cycles += 1;
      return originalGetChanges(since, limit);
    };

    await engine.start();
    await settle();
    const afterStart = cycles;
    await engine.stop();
    clock.advance(10000);
    await settle();
    assert.equal(cycles, afterStart);
  });

  it('18. tope de reruns consecutivos sin espera: el siguiente espera pushDebounceMs', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    server.seed('Nota.md', 'remoto');
    const fs = new MemoryVaultFs({}, () => 1000);
    const originalStat = fs.stat.bind(fs);
    let block = true;
    fs.stat = async (path: string) => {
      if (block && path === 'Nota.md') return { size: 999, mtime: 999 };
      return originalStat(path);
    };
    const engine = createSyncEngine({
      fs,
      index: new MemoryIndexStore(),
      transport: server,
      clock,
      config: { pushDebounceMs: 1500 },
    });
    let cycles = 0;
    const originalGetChanges = server.getChanges.bind(server);
    server.getChanges = async (since: number, limit?: number) => {
      cycles += 1;
      return originalGetChanges(since, limit);
    };

    await engine.syncNow();
    assert.equal(cycles, 3); // MAX_IMMEDIATE_RERUNS, sin bucle infinito
    clock.advance(1499);
    await settle();
    assert.equal(cycles, 3);

    block = false;
    clock.advance(1);
    await settle();
    assert.equal(cycles, 4);
  });
});

/** Entradas `log` de la lista de eventos, en orden. */
function fileLogs(events: SyncEvent[]): SyncLogEntry[] {
  return events
    .filter((event): event is Extract<SyncEvent, { type: 'log' }> => event.type === 'log')
    .map((event) => event.entry);
}

/** Eventos `progress` de la lista de eventos, en orden. */
function progressEvents(events: SyncEvent[]): { done: number; total: number }[] {
  return events
    .filter((event): event is Extract<SyncEvent, { type: 'progress' }> => event.type === 'progress')
    .map((event) => ({ done: event.done, total: event.total }));
}

describe('core-engine: sincronización visible', () => {
  it('§2.3: servidor por detrás del cursor → reset, índice vacío y sube todo', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola', 'Otra.md': 'adios' }, () => 1000);
    const index = new MemoryIndexStore();
    index.seed({ cursor: 609, entries: [{ id: 'viejo', path: 'Fantasma.md', version: 1, hash: 'h', size: 3, mtime: 1 }] });
    const engine = createSyncEngine({ fs, index, transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    const report = await engine.syncNow();

    assert.equal(engine.status, 'idle');
    assert.equal(index.cursor, 0);
    assert.equal(index.entries.size, 2);
    assert.deepEqual(server.livePaths(), ['Nota.md', 'Otra.md']);
    assert.equal(report.pushed, 2);
    assert.ok(fileLogs(events).some((entry) => entry.action === 'reset'));
    await engine.stop();
  });

  it('criterio 4: fallo de lectura por fichero, el resto sube y retry-ok al arreglarlo', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    const fs = new MemoryVaultFs({ 'bueno.md': 'ok', 'malo.md': 'no' }, () => 1000);
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    const originalRead = fs.read.bind(fs);
    let broken = true;
    fs.read = async (path: string): Promise<Uint8Array> => {
      if (broken && path === 'malo.md') throw new Error('no se pudo leer');
      return originalRead(path);
    };

    await engine.syncNow();
    assert.equal(engine.status, 'idle');
    assert.equal(server.fileByPath('bueno.md')?.version, 1);
    assert.equal(server.fileByPath('malo.md'), undefined);

    let states = await engine.fileStates();
    const failed = states.find((state) => state.path === 'malo.md');
    assert.equal(failed?.kind, 'failed');
    assert.equal(failed?.attempts, 1);
    assert.ok(failed?.detail?.includes('no se pudo leer'));

    // Espera creciente: a los 2000 ms reintenta y vuelve a fallar (intento 2).
    clock.advance(2000);
    await engine.syncNow();
    states = await engine.fileStates();
    assert.equal(states.find((state) => state.path === 'malo.md')?.attempts, 2);

    // Arreglado: al vencer el segundo intento (4000 ms más) sube y emite retry-ok.
    broken = false;
    clock.advance(4000);
    await engine.syncNow();
    assert.equal(server.fileByPath('malo.md')?.version, 1);
    assert.ok(fileLogs(events).some((entry) => entry.action === 'retry-ok' && entry.path === 'malo.md'));
    states = await engine.fileStates();
    assert.equal(states.find((state) => state.path === 'malo.md')?.kind, 'synced');
    await engine.stop();
  });

  it('criterio 5: error no de red → estado error y nuevo intento programado', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const index = new MemoryIndexStore();
    const engine = createSyncEngine({
      fs,
      index,
      transport: server,
      clock,
      config: { retryBaseMs: 2000, retryMaxMs: 60000 },
    });
    let calls = 0;
    const originalGetChanges = server.getChanges.bind(server);
    server.getChanges = async () => {
      calls += 1;
      throw new ServerError(500, 'internal', 'boom');
    };

    await assert.rejects(engine.syncNow());
    assert.equal(engine.status, 'error');
    assert.equal(calls, 1);

    clock.advance(1999);
    await settle();
    assert.equal(calls, 1);
    clock.advance(1);
    await settle();
    assert.equal(calls, 2);

    server.getChanges = originalGetChanges;
    await engine.syncNow();
    assert.equal(engine.status, 'idle');
    await engine.stop();
  });

  it('criterio 6: el cursor no pasa del primer cambio que falla; no usa getFile', async () => {
    const server = new MemoryServer();
    const a = server.seed('a.md', 'aaa');
    const b = server.seed('b.md', 'bbb');
    const fs = new MemoryVaultFs({}, () => 1000);
    const index = new MemoryIndexStore();
    const clock = new FakeClock();
    const engine = createSyncEngine({
      fs,
      index,
      transport: server,
      clock,
      config: { deviceName: 'A', retryBaseMs: 100 },
    });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    let getFileCalls = 0;
    const originalGetFile = server.getFile.bind(server);
    server.getFile = async (id: string) => {
      getFileCalls += 1;
      return originalGetFile(id);
    };
    const originalGetBlob = server.getBlob.bind(server);
    let broken = true;
    server.getBlob = async (hash: string): Promise<Uint8Array> => {
      if (broken && hash === a.hash) throw new ServerError(404, 'blob_not_found', 'no está');
      return originalGetBlob(hash);
    };

    await engine.syncNow();
    assert.equal(text(await fs.read('b.md')), 'bbb');
    assert.equal(await fs.stat('a.md'), null);
    // El cursor se queda justo antes del cambio que falló (a.seq = 1).
    assert.equal(index.cursor, a.seq - 1);
    let states = await engine.fileStates();
    assert.equal(states.find((state) => state.path === 'a.md')?.kind, 'failed');

    // Antes de que venza la espera no se reintenta, pero el cursor sigue topado.
    clock.advance(50);
    await engine.syncNow();
    assert.equal(index.cursor, a.seq - 1);
    states = await engine.fileStates();
    assert.equal(states.find((state) => state.path === 'a.md')?.attempts, 1);

    // Al vencer la espera y arreglarse, el cambio se vuelve a bajar y el cursor avanza.
    broken = false;
    clock.advance(50);
    await engine.syncNow();
    assert.equal(text(await fs.read('a.md')), 'aaa');
    assert.equal(index.cursor, b.seq);
    assert.ok(fileLogs(events).some((entry) => entry.action === 'retry-ok' && entry.path === 'a.md'));
    assert.equal(getFileCalls, 0);
    states = await engine.fileStates();
    assert.equal(states.find((state) => state.path === 'a.md')?.kind, 'synced');
    await engine.stop();
  });

  it('fileStates: synced, pending y excluded con motivo, ordenado por ruta', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs(
      {
        'Nota.md': 'hola',
        'Otra.md': 'nueva',
        '.trash/viejo.md': 'papelera',
        '.codice/local/index.json': '{}',
        '.codice/workspace-1.json': '{}',
        'CON.md': 'reservado',
      },
      () => 1000,
    );
    const index = new MemoryIndexStore();
    index.seed({ cursor: 0, entries: [{ id: 'n1', path: 'Nota.md', version: 1, hash: 'h', size: 4, mtime: 1000 }] });
    const engine = createSyncEngine({ fs, index, transport: server });

    const states = await engine.fileStates();
    const byPath = new Map(states.map((state) => [state.path, state]));
    assert.equal(byPath.get('Nota.md')?.kind, 'synced');
    assert.equal(byPath.get('Otra.md')?.kind, 'pending');
    assert.equal(byPath.get('.trash/viejo.md')?.kind, 'excluded');
    assert.equal(byPath.get('.trash/viejo.md')?.detail, 'Papelera local');
    assert.equal(byPath.get('.codice/local/index.json')?.detail, 'Datos de este dispositivo');
    assert.equal(byPath.get('.codice/workspace-1.json')?.detail, 'Pestañas de este dispositivo');
    assert.equal(byPath.get('CON.md')?.kind, 'excluded');
    assert.match(byPath.get('CON.md')?.detail ?? '', /reservado/);
    assert.deepEqual(states.map((state) => state.path), [...states.map((state) => state.path)].sort());
  });

  it('syncedAt y registro: cycle-start/end solo con trabajo', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    clock.time = 5000;
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const index = new MemoryIndexStore();
    const engine = createSyncEngine({ fs, index, transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();
    const entry = [...index.entries.values()].find((candidate) => candidate.path === 'Nota.md');
    assert.ok(entry);
    assert.equal(entry.syncedAt, 5000);

    const entries = fileLogs(events);
    assert.ok(entries.some((log) => log.action === 'uploaded' && log.path === 'Nota.md' && log.direction === 'up'));
    assert.equal(entries.filter((log) => log.action === 'cycle-start').length, 1);
    const end = entries.find((log) => log.action === 'cycle-end');
    assert.ok(end);
    assert.equal(end.detail, '↑1 ↓0 · 0,0 s');

    const before = fileLogs(events).filter((log) => log.action === 'cycle-start' || log.action === 'cycle-end').length;
    await engine.syncNow();
    const after = fileLogs(events).filter((log) => log.action === 'cycle-start' || log.action === 'cycle-end').length;
    assert.equal(after, before);
    await engine.stop();
  });

  it('offline y online se registran una sola vez por transición', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const engine = createSyncEngine({
      fs,
      index: new MemoryIndexStore(),
      transport: server,
      clock,
      config: { retryBaseMs: 2000, retryMaxMs: 60000 },
    });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));
    const originalGetChanges = server.getChanges.bind(server);
    server.getChanges = async () => {
      throw new NetworkError('caído');
    };

    await assert.rejects(engine.syncNow());
    await assert.rejects(engine.syncNow());
    assert.equal(engine.status, 'offline');
    assert.equal(fileLogs(events).filter((log) => log.action === 'offline').length, 1);

    server.getChanges = originalGetChanges;
    await engine.syncNow();
    assert.equal(engine.status, 'idle');
    assert.equal(fileLogs(events).filter((log) => log.action === 'online').length, 1);
    await engine.stop();
  });

  it('ensureLoaded memoiza la carga ante llamadas concurrentes', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const index = new MemoryIndexStore();
    let loads = 0;
    const originalLoad = index.load.bind(index);
    index.load = async () => {
      loads += 1;
      await new Promise((done) => setTimeout(done, 0));
      return originalLoad();
    };
    const engine = createSyncEngine({ fs, index, transport: server });

    await Promise.all([engine.fileStates(), engine.syncNow()]);

    assert.equal(loads, 1);
    await engine.stop();
  });

  it('fileStates marca excluded las rutas inválidas que informa el VaultFs', async () => {
    const server = new MemoryServer();
    const collision = 'hay otro fichero con el mismo nombre escrito de otra forma';
    const fs = new MemoryVaultFs({ 'Canción.md': 'uno', 'Otra.md': 'dos' }, () => 1000);
    fs.invalid.push({ path: 'Cancio\u0301n.md', reason: collision });
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    const states = await engine.fileStates();
    const excluded = states.find((state) => state.path === 'Cancio\u0301n.md');
    assert.equal(excluded?.kind, 'excluded');
    assert.equal(excluded?.detail, collision);

    await engine.syncNow();
    const invalidEvent = events.find(
      (event): event is Extract<SyncEvent, { type: 'invalid-paths' }> => event.type === 'invalid-paths',
    );
    assert.ok(invalidEvent);
    assert.equal(invalidEvent.items.some((item) => item.path === 'Cancio\u0301n.md'), true);
  });

  it('reset: si el commit falla, no vacía la memoria', async () => {
    const server = new MemoryServer();
    const clock = new FakeClock();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const index = new MemoryIndexStore();
    index.seed({ cursor: 609, entries: [{ id: 'viejo', path: 'Fantasma.md', version: 1, hash: 'h', size: 3, mtime: 1 }] });
    const originalCommit = index.commit.bind(index);
    let failOnce = true;
    index.commit = async (batch) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('commit roto');
      }
      return originalCommit(batch);
    };
    const engine = createSyncEngine({ fs, index, transport: server, clock });

    await assert.rejects(engine.syncNow());
    assert.equal(index.cursor, 609);
    assert.equal(index.entries.has('viejo'), true);
    const states = await engine.fileStates();
    assert.equal(states.some((state) => state.path === 'Fantasma.md'), true);
    await engine.stop();
  });
});

describe('core-engine: progreso y reconexión', () => {
  it('progress: la bajada conoce el total y cierra con done === total', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    server.seed('a.md', 'a');
    server.seed('b.md', 'b');
    server.seed('c.md', 'c');
    const fs = new MemoryVaultFs({}, () => 1000);
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();

    assert.deepEqual(progressEvents(events), [
      { done: 0, total: 3 },
      { done: 3, total: 3 },
    ]);
    await engine.stop();
  });

  it('progress: la subida detecta los cambios locales y cierra con done === total', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'a.md': 'a', 'b.md': 'b' }, () => 1000);
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();

    assert.deepEqual(progressEvents(events), [
      { done: 0, total: 2 },
      { done: 2, total: 2 },
    ]);
    await engine.stop();
  });

  it('progress: el total crece al descubrir la subida; todo done queda acotado', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    server.seed('remoto.md', 'remoto');
    const fs = new MemoryVaultFs({ 'local.md': 'local' }, () => 1000);
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server, clock, config: { deviceName: 'A' } });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();

    const progress = progressEvents(events);
    assert.deepEqual(progress, [
      { done: 0, total: 1 },
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ]);
    for (const event of progress) assert.ok(event.done <= event.total);
    await engine.stop();
  });

  it('progress: emite como mucho cada progressIntervalMs mientras avanza', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) server.seed(name, name);
    const fs = new MemoryVaultFs({}, () => 1000);
    const originalGetBlob = server.getBlob.bind(server);
    server.getBlob = async (hash: string): Promise<Uint8Array> => {
      clock.advance(100);
      return originalGetBlob(hash);
    };
    const engine = createSyncEngine({
      fs,
      index: new MemoryIndexStore(),
      transport: server,
      clock,
      config: { deviceName: 'A', progressIntervalMs: 150 },
    });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();

    // El reloj avanza 100 ms por descarga y el cambio se cuenta al terminar: el primer
    // evento intermedio llega con done === 2 (a los 200 ms); el cierre siempre con done === total.
    assert.deepEqual(progressEvents(events), [
      { done: 0, total: 4 },
      { done: 2, total: 4 },
      { done: 4, total: 4 },
    ]);
    await engine.stop();
  });

  it('progress: un ciclo sin trabajo no emite nada', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({}, () => 1000);
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport: server, clock });
    const events: SyncEvent[] = [];
    engine.on((event) => events.push(event));

    await engine.syncNow();

    assert.deepEqual(progressEvents(events), []);
    await engine.stop();
  });

  it('syncNow llama a transport.reconnectNow antes del ciclo', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    let calls = 0;
    const transport = {
      getChanges: (since: number, limit?: number) => server.getChanges(since, limit),
      getFile: (id: string) => server.getFile(id),
      putFile: (id: string, req: Parameters<typeof server.putFile>[1]) => server.putFile(id, req),
      deleteFile: (id: string, req: Parameters<typeof server.deleteFile>[1]) => server.deleteFile(id, req),
      hasBlob: (hash: string) => server.hasBlob(hash),
      putBlob: (hash: string, data: Uint8Array) => server.putBlob(hash, data),
      getBlob: (hash: string) => server.getBlob(hash),
      listVersions: (id: string) => server.listVersions(id),
      subscribe: (onHead: (seq: number) => void, onConnection: (connected: boolean) => void) =>
        server.subscribe(onHead, onConnection),
      reconnectNow: () => {
        calls += 1;
      },
    };
    const engine = createSyncEngine({ fs, index: new MemoryIndexStore(), transport, config: { deviceName: 'A' } });

    await engine.syncNow();

    assert.equal(calls, 1);
    await engine.stop();
  });

  it('reconnectNow no se llama en debounce, sondeo ni reintento; sí en syncNow', async () => {
    const clock = new FakeClock();
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    let calls = 0;
    const originalGetChanges = server.getChanges.bind(server);
    let failures = 0;
    server.getChanges = async (since: number, limit?: number) => {
      if (failures > 0) {
        failures -= 1;
        throw new NetworkError('caído');
      }
      return originalGetChanges(since, limit);
    };
    const transport = {
      getChanges: (since: number, limit?: number) => server.getChanges(since, limit),
      getFile: (id: string) => server.getFile(id),
      putFile: (id: string, req: Parameters<typeof server.putFile>[1]) => server.putFile(id, req),
      deleteFile: (id: string, req: Parameters<typeof server.deleteFile>[1]) => server.deleteFile(id, req),
      hasBlob: (hash: string) => server.hasBlob(hash),
      putBlob: (hash: string, data: Uint8Array) => server.putBlob(hash, data),
      getBlob: (hash: string) => server.getBlob(hash),
      listVersions: (id: string) => server.listVersions(id),
      subscribe: (onHead: (seq: number) => void, onConnection: (connected: boolean) => void) =>
        server.subscribe(onHead, onConnection),
      reconnectNow: () => {
        calls += 1;
      },
    };
    const engine = createSyncEngine({
      fs,
      index: new MemoryIndexStore(),
      transport,
      clock,
      config: { deviceName: 'A', pushDebounceMs: 1500, pollIntervalMs: 60000, retryBaseMs: 2000 },
    });

    engine.notifyLocalChange();
    clock.advance(1500);
    await settle();
    assert.equal(calls, 0, 'el debounce de subida no reconecta');

    await engine.start();
    await settle();
    clock.advance(60000);
    await settle();
    assert.equal(calls, 0, 'el sondeo no reconecta');

    failures = 1;
    await assert.rejects(engine.syncNow());
    assert.equal(calls, 1, 'syncNow sí reconecta');
    clock.advance(2000);
    await settle();
    assert.equal(calls, 1, 'el reintento no reconecta');

    await engine.stop();
  });
});
