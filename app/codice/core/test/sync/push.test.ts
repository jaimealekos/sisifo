import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { push } from '../../src/sync/push.ts';
import type { CycleState, EngineContext } from '../../src/sync/engine.ts';
import { DEFAULT_SYNC_CONFIG } from '../../src/types.ts';
import type { FileId, IndexEntry, SyncEngineConfig, SyncEvent } from '../../src/types.ts';
import { NetworkError, ServerError } from '../../src/errors.ts';
import { sha256Hex } from '../../src/hash.ts';
import { MemoryVaultFs } from '../support/memory-fs.ts';
import { MemoryServer } from '../support/memory-server.ts';

const encoder = new TextEncoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);

function emptyState(): CycleState {
  return { pulled: 0, pushed: 0, conflicts: 0, deletesBlocked: 0, invalid: [], had409: false, progressTotal: 0, progressDone: 0 };
}

interface Harness {
  ctx: EngineContext;
  entries: Map<FileId, IndexEntry>;
  events: SyncEvent[];
  confirm: () => void;
}

function harness(server: MemoryServer, fs: MemoryVaultFs, config: Partial<SyncEngineConfig> = {}): Harness {
  const entries = new Map<FileId, IndexEntry>();
  const events: SyncEvent[] = [];
  let confirmed = false;
  const ctx: EngineContext = {
    fs,
    transport: server,
    config: { ...DEFAULT_SYNC_CONFIG, ...config },
    entries,
    failures: new Map(),
    clock: { now: () => 1000, setTimeout: () => 0, clearTimeout: () => undefined },
    newId: () => `id-${entries.size + 1}`,
    emit: (event) => events.push(event),
    commit: async (batch) => {
      for (const entry of batch.put ?? []) entries.set(entry.id, entry);
      for (const id of batch.remove ?? []) entries.delete(id);
    },
    getCursor: () => 0,
    markRerun: () => undefined,
    beginWork: () => undefined,
    consumeDeletesConfirmation: () => {
      const value = confirmed;
      confirmed = false;
      return value;
    },
    getMassDeleteNotice: () => '',
    setMassDeleteNotice: () => undefined,
    addProgressTotal: () => undefined,
    addProgressDone: () => undefined,
  };
  return { ctx, entries, events, confirm: () => { confirmed = true; } };
}

function entry(id: FileId, path: string, over: Partial<IndexEntry> = {}): IndexEntry {
  return { id, path, version: 1, hash: '', size: 0, mtime: 0, ...over };
}

function entryFrom(remote: { id: FileId; path: string; version: number; hash: string; size: number; mtime: number }): IndexEntry {
  return { id: remote.id, path: remote.path, version: remote.version, hash: remote.hash, size: remote.size, mtime: remote.mtime };
}

describe('push', () => {
  it('created: crea la entrada y sube el fichero', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    const file = server.fileByPath('Nota.md');
    assert.ok(file);
    assert.equal(file.version, 1);
    assert.equal(h.entries.get(file.id)?.version, 1);
    assert.equal(state.pushed, 1);
  });

  it('modified: sube una versión nueva', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const fs = new MemoryVaultFs({ 'Nota.md': 'adios' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry(remote.id, 'Nota.md', { hash: remote.hash, size: remote.size, mtime: remote.mtime }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(server.fileById(remote.id)?.version, 2);
    assert.equal(h.entries.get(remote.id)?.version, 2);
  });

  it('moved: reenvía el mismo id con la ruta nueva', async () => {
    const server = new MemoryServer();
    const remote = server.seed('a/Nota.md', 'hola');
    const fs = new MemoryVaultFs({ 'b/Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry(remote.id, 'a/Nota.md', { hash: remote.hash, size: remote.size, mtime: remote.mtime }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    const file = server.fileById(remote.id);
    assert.ok(file);
    assert.equal(file.path, 'b/Nota.md');
    assert.equal(file.version, 2);
    assert.equal(server.fileByPath('a/Nota.md'), undefined);
  });

  it('deleted: borra en el servidor y quita la entrada', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entry(remote.id, 'Nota.md', { hash: remote.hash, size: remote.size, mtime: remote.mtime }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(server.fileById(remote.id)?.deleted, true);
    assert.equal(h.entries.has(remote.id), false);
  });

  it('freno de borrados: bloquea, avisa y luego confirma', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    for (let i = 0; i < 25; i += 1) {
      const remote = server.seed(`n${i}.md`, `c${i}`);
      h.entries.set(remote.id, entryFrom(remote));
    }
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(state.deletesBlocked, 25);
    const mass = h.events.find((event) => event.type === 'mass-delete');
    assert.ok(mass);
    assert.equal(mass.paths.length, 25);
    assert.equal(server.livePaths().length, 25);

    h.confirm();
    const second = emptyState();
    await push(h.ctx, second, { isLastRound: false });
    assert.equal(second.deletesBlocked, 0);
    assert.equal(h.entries.size, 0);
    assert.equal(server.livePaths().length, 0);
  });

  it('version_conflict: cuenta 409 y no toca la entrada', async () => {
    const server = new MemoryServer();
    const remote = server.seed('Nota.md', 'hola');
    const otherHash = await sha256Hex(bytes('otro'));
    await server.putBlob(otherHash, bytes('otro'));
    await server.putFile(remote.id, {
      opId: 'other',
      baseVersion: 1,
      path: 'Nota.md',
      hash: otherHash,
      size: 4,
      mtime: 2000,
    });
    const fs = new MemoryVaultFs({ 'Nota.md': 'adios' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set(remote.id, entryFrom(remote));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(state.had409, true);
    assert.equal(h.entries.get(remote.id)?.version, 1);
  });

  it('path_conflict con ocupante desconocido: solo cuenta 409', async () => {
    const server = new MemoryServer();
    server.seed('x.md', 'otro');
    const fs = new MemoryVaultFs({ 'X.md': 'mio' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set('mio', entry('mio', 'X.md', { version: 0, hash: '', size: 0, mtime: 0 }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(state.had409, true);
    assert.equal(h.entries.get('mio')?.path, 'X.md');
  });

  it('path_conflict en la última ronda: aparta el fichero local', async () => {
    const server = new MemoryServer();
    server.seed('x.md', 'otro');
    const fs = new MemoryVaultFs({ 'X.md': 'mio' }, () => 1000);
    const h = harness(server, fs, { deviceName: 'A' });
    h.entries.set('mio', entry('mio', 'X.md', { version: 0, hash: '', size: 0, mtime: 0 }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: true });

    const conflictPath = [...fs.files.keys()].find((path) => path.includes('conflicto'));
    assert.ok(conflictPath);
    assert.equal(h.entries.get('mio')?.path, conflictPath);
    assert.equal(state.conflicts, 1);
  });

  it('blob_missing 412: sube el blob y reintenta una vez', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    server.hasBlob = async () => true; // miente: el blob no está en el servidor
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(server.fileByPath('Nota.md')?.version, 1);
    assert.equal(state.pushed, 1);
  });

  it('invalid_path 422: registra el fallo y sigue con el siguiente', async () => {
    const server = new MemoryServer();
    const original = server.putFile.bind(server);
    server.putFile = async (id, req) => {
      if (req.path === 'malo.md') throw new ServerError(422, 'invalid_path', 'ruta no válida');
      return original(id, req);
    };
    const fs = new MemoryVaultFs({ 'bueno.md': 'hola', 'malo.md': 'adios' }, () => 1000);
    const h = harness(server, fs);
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(h.ctx.failures.size, 1);
    assert.equal(state.pushed, 1);
    assert.equal(server.fileByPath('bueno.md')?.version, 1);
    assert.equal(server.fileByPath('malo.md'), undefined);
  });

  it('idempotencia: reenvía el mismo opId y no crea versión nueva', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    server.loseNextResponse = true;

    await assert.rejects(push(h.ctx, emptyState(), { isLastRound: false }), NetworkError);
    const created = [...h.entries.values()][0];
    assert.ok(created);
    assert.equal(created.version, 0);
    assert.ok(created.opId);

    await push(h.ctx, emptyState(), { isLastRound: false });

    assert.equal(server.fileByPath('Nota.md')?.version, 1);
    assert.equal(h.entries.get(created.id)?.version, 1);
  });

  it('file_not_found con base_version > 0: rehace la entrada como creación', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    h.entries.set('viejo', entry('viejo', 'Nota.md', { version: 3, hash: 'otro-hash', size: 4, mtime: 1 }));
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    const file = server.fileByPath('Nota.md');
    assert.ok(file);
    assert.equal(file.version, 1);
    assert.equal(state.pushed, 1);
    assert.equal(h.entries.has('viejo'), false);
    assert.equal(h.entries.get(file.id)?.version, 1);
  });

  it('deleteFile 404 file_not_found: quita la entrada sin fallo', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({}, () => 1000);
    const h = harness(server, fs);
    h.entries.set('x', entry('x', 'Nota.md', { hash: 'h', size: 4, mtime: 1000 }));
    server.deleteFile = async () => {
      throw new ServerError(404, 'file_not_found', 'no existe');
    };
    const state = emptyState();

    await push(h.ctx, state, { isLastRound: false });

    assert.equal(h.entries.has('x'), false);
    assert.equal(h.ctx.failures.size, 0);
    assert.equal(state.had409, false);
  });

  it('progress: cuenta el cambio al terminar de subirlo, no al empezar', async () => {
    const server = new MemoryServer();
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, () => 1000);
    const h = harness(server, fs);
    const subidoAlContar: boolean[] = [];
    h.ctx.addProgressDone = () => {
      subidoAlContar.push(server.fileByPath('Nota.md') !== undefined);
    };

    await push(h.ctx, emptyState(), { isLastRound: false });

    assert.deepEqual(subidoAlContar, [true]);
  });
});
