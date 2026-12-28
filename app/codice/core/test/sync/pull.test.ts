import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pull } from '../../src/sync/pull.ts';
import { push } from '../../src/sync/push.ts';
import type { CycleState, EngineContext } from '../../src/sync/engine.ts';
import { DEFAULT_SYNC_CONFIG } from '../../src/types.ts';
import type { FileId, IndexEntry, RemoteFile, SyncEngineConfig, SyncLogEntry } from '../../src/types.ts';
import { sha256Hex } from '../../src/hash.ts';
import { MemoryVaultFs } from '../support/memory-fs.ts';
import { MemoryServer } from '../support/memory-server.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);
const text = (data: Uint8Array): string => decoder.decode(data);

function emptyState(): CycleState {
  return { pulled: 0, pushed: 0, conflicts: 0, deletesBlocked: 0, invalid: [], had409: false, progressTotal: 0, progressDone: 0 };
}

function entryFrom(remote: RemoteFile, path: string): IndexEntry {
  return { id: remote.id, path, version: remote.version, hash: remote.hash, size: remote.size, mtime: remote.mtime };
}

interface Harness {
  ctx: EngineContext;
  entries: Map<FileId, IndexEntry>;
  cursor: () => number;
  rerun: () => boolean;
  events: string[];
  logs: SyncLogEntry[];
}

function harness(server: MemoryServer, fs: MemoryVaultFs, config: Partial<SyncEngineConfig> = {}): Harness {
  const entries = new Map<FileId, IndexEntry>();
  const events: string[] = [];
  const logs: SyncLogEntry[] = [];
  let cursor = 0;
  let rerun = false;
  const ctx: EngineContext = {
    fs,
    transport: server,
    config: { ...DEFAULT_SYNC_CONFIG, ...config },
    entries,
    failures: new Map(),
    clock: { now: () => 1000, setTimeout: () => 0, clearTimeout: () => undefined },
    newId: () => 'nuevo-id',
    emit: (event) => {
      if (event.type === 'log') logs.push(event.entry);
      else events.push(event.type);
    },
    commit: async (batch) => {
      for (const entry of batch.put ?? []) entries.set(entry.id, entry);
      for (const id of batch.remove ?? []) entries.delete(id);
      if (batch.cursor !== undefined) cursor = batch.cursor;
    },
    getCursor: () => cursor,
    markRerun: () => {
      rerun = true;
    },
    beginWork: () => undefined,
    consumeDeletesConfirmation: () => false,
    getMassDeleteNotice: () => '',
    setMassDeleteNotice: () => undefined,
    addProgressTotal: () => undefined,
    addProgressDone: () => undefined,
  };
  return { ctx, entries, cursor: () => cursor, rerun: () => rerun, events, logs };
}

describe('pull', () => {
  it('A.2: sin entrada y sin fichero local, descarga y guarda la entrada', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'hola');
    const entry = h.entries.get(remote.id);
    assert.ok(entry);
    assert.equal(entry.version, 1);
    assert.equal(entry.hash, remote.hash);
    assert.equal(h.cursor(), remote.seq);
    assert.equal(state.pulled, 1);
    assert.deepEqual(h.events, ['file-changed']);
  });

  it('B: eco de un cambio propio (misma versión) no toca nada', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entryFrom(remote, 'Nota.md'));
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(state.pulled, 0);
    assert.deepEqual(h.events, []);
  });

  it('C.1: borrado remoto con copia local igual manda el fichero a .trash', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const entry = entryFrom(remote, 'Nota.md');
    await server.deleteFile(remote.id, { opId: 'del-1', baseVersion: 1 });
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(await fs.stat('Nota.md'), null);
    assert.ok(await fs.stat('.trash/Nota.md'));
    assert.equal(h.entries.has(remote.id), false);
    assert.deepEqual(h.events, ['file-deleted']);
  });

  it('C.2: cambio de ruta remoto mueve el fichero local', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'hola');
    const entry = entryFrom(remote, 'a/Nota.md');
    await server.putFile(remote.id, {
      opId: 'mv-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remote.hash,
      size: remote.size,
      mtime: remote.mtime,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'hola');
    assert.equal(h.entries.get(remote.id)?.path, 'b/Nota.md');
    assert.deepEqual(h.events, ['file-moved']);
  });

  it('D.2: borrado local sin subir y cambio remoto: gana el remoto', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const entry = entryFrom(remote, 'Nota.md');
    const newHash = await sha256Hex(bytes('nuevo'));
    await server.putBlob(newHash, bytes('nuevo'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'Nota.md',
      hash: newHash,
      size: 5,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'nuevo');
    assert.equal(h.entries.get(remote.id)?.version, 2);
    assert.deepEqual(h.events, ['file-changed']);
  });

  it('E.1: borrado remoto con edición local: la edición gana y no se toca el fichero', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const entry = entryFrom(remote, 'Nota.md');
    await server.deleteFile(remote.id, { opId: 'del-1', baseVersion: 1 });
    const fs = new MemoryVaultFs({ 'Nota.md': 'editado' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'editado');
    assert.equal(h.entries.get(remote.id)?.version, 2);
    assert.deepEqual(h.events, []);
  });

  it('E.2: ediciones en líneas distintas se fusionan y quedan pendientes de subir', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'Nota.md');
    const remoteHash = await sha256Hex(bytes('A1\nlinea2'));
    await server.putBlob(remoteHash, bytes('A1\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'Nota.md',
      hash: remoteHash,
      size: 9,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'Nota.md': 'linea1\nB2' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'A1\nB2');
    const saved = h.entries.get(remote.id);
    assert.ok(saved);
    assert.equal(saved.version, 2);
    assert.equal(saved.hash, remoteHash);
    assert.equal(saved.size, 0);
    assert.equal(saved.mtime, 0);
    assert.deepEqual(h.events, ['file-changed']);
  });

  it('E.2: misma línea con valores distintos crea copia de conflicto', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'Nota.md');
    const remoteHash = await sha256Hex(bytes('A1\nlinea2'));
    await server.putBlob(remoteHash, bytes('A1\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'Nota.md',
      hash: remoteHash,
      size: 9,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'Nota.md': 'B1\nlinea2' }, () => 1000);
    const h = harness(server, fs, { deviceName: 'B' });
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'A1\nlinea2');
    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(text(await fs.read(conflictPath)), 'B1\nlinea2');
    assert.equal(state.conflicts, 1);
    assert.deepEqual(h.events, ['conflict']);
  });

  it('pagina los cambios hasta more === false', async () => {
    const server = new MemoryServer();
    const first = server.seed('a.md', 'a');
    server.seed('b.md', 'b');
    const last = server.seed('c.md', 'c');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs, { changesPageSize: 2 });
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(h.entries.size, 3);
    assert.equal(text(await fs.read('a.md')), 'a');
    assert.equal(text(await fs.read('c.md')), 'c');
    assert.equal(h.cursor(), last.seq);
    assert.equal(state.pulled, 3);
    assert.equal(first.seq, 1);
  });

  it('no escribe si el fichero local cambia entre la lectura y la escritura (rerun)', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'Nota.md');
    const remoteHash = await sha256Hex(bytes('A1\nlinea2'));
    await server.putBlob(remoteHash, bytes('A1\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'Nota.md',
      hash: remoteHash,
      size: 9,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'Nota.md': 'linea1\nB2' }, () => 1000);
    const originalRead = fs.read.bind(fs);
    let mutated = false;
    fs.read = async (path: string): Promise<Uint8Array> => {
      const data = await originalRead(path);
      if (!mutated) {
        mutated = true;
        const file = fs.files.get(path);
        if (file !== undefined) file.mtime += 100;
      }
      return data;
    };
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.equal(text(await fs.read('Nota.md')), 'linea1\nB2');
    assert.equal(h.rerun(), true);
    assert.equal(h.entries.get(remote.id)?.version, 1);
    assert.equal(h.cursor(), 0);
  });

  it('C.2: aparta el ocupante no reclamado de la ruta destino antes de mover', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'hola');
    const entry = entryFrom(remote, 'a/Nota.md');
    await server.putFile(remote.id, {
      opId: 'mv-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remote.hash,
      size: remote.size,
      mtime: remote.mtime,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'hola', 'b/Nota.md': 'ocupante' }, () => 1000);
    const h = harness(server, fs, { deviceName: 'A' });
    h.entries.set(remote.id, entry);

    await pull(h.ctx, emptyState());

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'hola');
    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(text(await fs.read(conflictPath)), 'ocupante');
  });

  it('C.2: aparta el ocupante reclamado por otra entrada antes de mover', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'hola');
    const entry = entryFrom(remote, 'a/Nota.md');
    await server.putFile(remote.id, {
      opId: 'mv-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remote.hash,
      size: remote.size,
      mtime: remote.mtime,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'hola', 'b/Nota.md': 'otro' }, () => 1000);
    const h = harness(server, fs, { deviceName: 'A' });
    h.entries.set(remote.id, entry);
    h.entries.set('otro-id', { id: 'otro-id', path: 'b/Nota.md', version: 1, hash: 'h', size: 4, mtime: 1000 });

    await pull(h.ctx, emptyState());

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'hola');
    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(text(await fs.read(conflictPath)), 'otro');
    assert.equal(h.entries.get('otro-id')?.path, conflictPath);
  });

  it('C.2: si el usuario guarda durante el renombrado, la edición sobrevive', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'contenido');
    const entry = entryFrom(remote, 'a/Nota.md');
    await server.putFile(remote.id, {
      opId: 'mv-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remote.hash,
      size: remote.size,
      mtime: remote.mtime,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'contenido' }, () => 1000);
    const originalMove = fs.move.bind(fs);
    let mutated = false;
    fs.move = async (from: string, to: string) => {
      const stat = await originalMove(from, to);
      if (!mutated) {
        mutated = true;
        const edited = encoder.encode('editado durante el move');
        const mtime = stat.mtime + 50;
        fs.files.set(to, { data: edited, mtime });
        return { size: edited.length, mtime };
      }
      return stat;
    };
    const h = harness(server, fs, { deviceName: 'A' });
    h.entries.set(remote.id, entry);

    await pull(h.ctx, emptyState());
    await pull(h.ctx, emptyState());

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'editado durante el move');
    assert.equal(h.entries.get(remote.id)?.path, 'b/Nota.md');

    await push(h.ctx, emptyState(), { isLastRound: false });
    const file = server.fileById(remote.id);
    assert.ok(file);
    assert.equal(file.path, 'b/Nota.md');
    assert.equal(text(await server.getBlob(file.hash)), 'editado durante el move');
  });

  it('E.2: renombrado remoto con edición local se fusiona en la ruta remota', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'a/Nota.md');
    const remoteHash = await sha256Hex(bytes('REMOTO\nlinea2'));
    await server.putBlob(remoteHash, bytes('REMOTO\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remoteHash,
      size: 13,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'linea1\nLOCAL' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);

    await pull(h.ctx, emptyState());

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'REMOTO\nLOCAL');
    assert.equal(h.entries.get(remote.id)?.path, 'b/Nota.md');

    await push(h.ctx, emptyState(), { isLastRound: false });
    assert.equal(server.fileById(remote.id)?.path, 'b/Nota.md');
  });

  it('E.2: binario con el mismo contenido que el remoto no crea copia de conflicto', async () => {
    const server = new MemoryServer();
    const content = new Uint8Array([1, 2, 3, 4]);
    const remote = server.seed('foto.png', new Uint8Array([0, 0, 0, 0]));
    const entry = entryFrom(remote, 'foto.png');
    const remoteHash = await sha256Hex(content);
    await server.putBlob(remoteHash, content);
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'foto.png',
      hash: remoteHash,
      size: 4,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'foto.png': content }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);
    const state = emptyState();

    await pull(h.ctx, state);

    assert.deepEqual([...(await fs.read('foto.png'))], [1, 2, 3, 4]);
    assert.equal(state.conflicts, 0);
    assert.equal(h.entries.get(remote.id)?.version, 2);
    assert.equal([...fs.files.keys()].some((path) => path.includes('conflicto')), false);
  });

  it('corta la página al primer descarte y no procesa los siguientes cambios', async () => {
    const server = new MemoryServer();
    server.seed('a.md', 'aaa');
    const second = server.seed('b.md', 'bbb');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs, { changesPageSize: 10 });
    const originalStat = fs.stat.bind(fs);
    let block = true;
    fs.stat = async (path: string) => {
      if (block && path === 'a.md') return { size: 999, mtime: 999 };
      return originalStat(path);
    };

    await pull(h.ctx, emptyState());
    assert.equal(h.cursor(), 0);
    assert.equal(await fs.stat('b.md'), null);

    await pull(h.ctx, emptyState());
    assert.equal(h.cursor(), 0);

    block = false;
    await pull(h.ctx, emptyState());
    assert.equal(text(await fs.read('a.md')), 'aaa');
    assert.equal(text(await fs.read('b.md')), 'bbb');
    assert.equal(h.cursor(), second.seq);
  });

  it('corta la página en el segundo descarte y deja el cursor en el primero', async () => {
    const server = new MemoryServer();
    const first = server.seed('a.md', 'aaa');
    server.seed('b.md', 'bbb');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs, { changesPageSize: 10 });
    const originalStat = fs.stat.bind(fs);
    fs.stat = async (path: string) => {
      if (path === 'b.md') return { size: 999, mtime: 999 };
      return originalStat(path);
    };

    await pull(h.ctx, emptyState());

    assert.equal(h.cursor(), first.seq);
    assert.equal(text(await fs.read('a.md')), 'aaa');
    assert.equal(await originalStat('b.md'), null);
  });

  it('E.2: aparta el ocupante no reclamado de remote.path antes de fusionar', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'a/Nota.md');
    const remoteHash = await sha256Hex(bytes('REMOTO\nlinea2'));
    await server.putBlob(remoteHash, bytes('REMOTO\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remoteHash,
      size: 13,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'linea1\nLOCAL', 'b/Nota.md': 'ocupante' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);

    await pull(h.ctx, emptyState());

    assert.equal(await fs.stat('a/Nota.md'), null);
    assert.equal(text(await fs.read('b/Nota.md')), 'REMOTO\nLOCAL');
    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(text(await fs.read(conflictPath)), 'ocupante');
  });

  it('C.2: no mueve una entrada reclamante cuyo fichero ya no existe', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'hola');
    const entry = entryFrom(remote, 'a/Nota.md');
    await server.putFile(remote.id, {
      opId: 'mv-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remote.hash,
      size: remote.size,
      mtime: remote.mtime,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'hola', 'b/Nota.md': 'ocupante' }, () => 1000);
    const h = harness(server, fs, { deviceName: 'A' });
    h.entries.set(remote.id, entry);
    h.entries.set('fantasma', { id: 'fantasma', path: 'B/Nota.md', version: 1, hash: 'h', size: 4, mtime: 1000 });

    await pull(h.ctx, emptyState());

    assert.equal(h.entries.has('fantasma'), false);
    assert.equal(text(await fs.read('b/Nota.md')), 'hola');
    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(text(await fs.read(conflictPath)), 'ocupante');
  });

  it('E.2: si guarda tras el renombrado pero antes de escribir, conserva la ruta nueva', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'linea1\nlinea2');
    const entry = entryFrom(remote, 'a/Nota.md');
    const remoteHash = await sha256Hex(bytes('REMOTO\nlinea2'));
    await server.putBlob(remoteHash, bytes('REMOTO\nlinea2'));
    await server.putFile(remote.id, {
      opId: 'up-1',
      baseVersion: 1,
      path: 'b/Nota.md',
      hash: remoteHash,
      size: 13,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'a/Nota.md': 'linea1\nLOCAL' }, () => 1000);
    const originalMove = fs.move.bind(fs);
    fs.move = async (from: string, to: string) => {
      const stat = await originalMove(from, to);
      const edited = encoder.encode('linea1\nNUEVO');
      fs.files.set(to, { data: edited, mtime: stat.mtime + 50 });
      return stat;
    };
    const h = harness(server, fs);
    h.entries.set(remote.id, entry);

    await pull(h.ctx, emptyState());

    const saved = h.entries.get(remote.id);
    assert.ok(saved);
    assert.equal(saved.path, 'b/Nota.md');
    assert.equal(saved.size, 0);
    assert.equal(saved.mtime, 0);

    fs.move = originalMove;
    await pull(h.ctx, emptyState());
    assert.equal(text(await fs.read('b/Nota.md')), 'REMOTO\nNUEVO');
  });

  it('progress: cuenta el cambio al terminar de aplicarlo, no al empezar', async () => {
    const server = new MemoryServer();
    server.seed('Nota.md', 'hola');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    const descargadoAlContar: boolean[] = [];
    h.ctx.addProgressDone = () => {
      descargadoAlContar.push(fs.files.has('Nota.md'));
    };

    await pull(h.ctx, emptyState());

    assert.deepEqual(descargadoAlContar, [true]);
  });
});
