import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { VaultUnavailableError } from '@codice/core';
import type { VaultEvent, VaultRef } from '../../app/src/platform.ts';
import { VaultSession, type VaultSessionDeps } from '../src/host/vault-session.ts';
import { journalPath } from '../src/host/link.ts';
import { MemoryServer } from '../../core/test/support/memory-server.ts';
import { defer, removeDir } from '../../core/test/support/cleanup.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);
/** Vigilante desactivado para las pruebas que no lo necesitan. */
const noWatch: NonNullable<VaultSessionDeps['watch']> = () => () => {};

async function tempFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-vault-'));
  defer(t, () => removeDir(folder));
  return folder;
}

function ref(folder: string): VaultRef {
  return { localId: 'local-test', name: 'Pruebas', folder, remoteVaultId: null };
}

function deps(folder: string, over: Partial<VaultSessionDeps> = {}): VaultSessionDeps {
  return { ref: ref(folder), deviceName: 'test', transport: null, remoteFiles: null, watch: noWatch, ...over };
}

async function waitUntil(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(25);
  }
  return check();
}

describe('VaultSession', () => {
  it('open sobre una carpeta inexistente lanza VaultUnavailableError', async (t) => {
    const base = await tempFolder(t);
    await assert.rejects(VaultSession.open(deps(join(base, 'no-existe'))), VaultUnavailableError);
  });

  it('sin transporte: offline, las operaciones de fichero funcionan y syncNow avisa', async (t) => {
    const folder = await tempFolder(t);
    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());

    assert.equal(session.syncStatus, 'offline');
    await session.write('a.md', bytes('hola'));
    assert.deepEqual(await session.read('a.md'), bytes('hola'));
    assert.equal((await session.stat('a.md'))?.size, 4);
    assert.deepEqual(await session.listVersions('a.md'), []);
    await assert.rejects(session.syncNow(), /no está vinculado/);
  });

  it('con MemoryServer: escribe, sincroniza y recupera la versión', async (t) => {
    const folder = await tempFolder(t);
    const server = new MemoryServer();
    const session = await VaultSession.open(deps(folder, { transport: server, remoteFiles: 0 }));
    defer(t, () => session.close());

    await session.write('a.md', bytes('contenido'));
    session.notifyLocalChange('a.md');
    await session.syncNow();

    assert.deepEqual(server.livePaths(), ['a.md']);
    const versions = await session.listVersions('a.md');
    assert.equal(versions.length, 1);
    const version = versions[0];
    assert.ok(version);
    assert.equal(decoder.decode(await session.readVersion(version.hash)), 'contenido');
  });

  it('un fichero creado por fuera llega como external-change', async (t) => {
    const folder = await tempFolder(t);
    const session = await VaultSession.open(deps(folder, { watch: undefined }));
    defer(t, () => session.close());

    const events: VaultEvent[] = [];
    const off = session.on((event) => events.push(event));
    defer(t, off);

    await writeFile(join(folder, 'nuevo.md'), 'x', 'utf8');
    const arrived = await waitUntil(
      () => events.some((event) => event.type === 'external-change' && event.path === 'nuevo.md'),
      3000,
    );
    assert.equal(arrived, true);
  });

  it('resolveResource valida la ruta y la limita a la carpeta', async (t) => {
    const folder = await tempFolder(t);
    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());
    await session.write('img/a.png', bytes('png'));

    assert.equal(session.resolveResource('../x'), null);
    assert.equal(session.resolveResource('C:/Windows/x'), null);
    assert.equal(session.resolveResource('img/no.png'), null);
    assert.equal(session.resolveResource('img/a.png'), join(resolve(folder), 'img', 'a.png'));
  });

  it('resolveResource rechaza ficheros reales fuera del vault (hermano y enlace)', async (t) => {
    const base = await tempFolder(t);
    const folder = join(base, 'vault');
    await mkdir(folder, { recursive: true });
    const sibling = join(base, 'hermano.md');
    await writeFile(sibling, 'fuera', 'utf8');
    const outside = join(base, 'fuera');
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, 'dentro.md'), 'fuera', 'utf8');
    assert.equal(existsSync(sibling), true);

    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());

    assert.equal(session.resolveResource('../hermano.md'), null);
    assert.equal(session.resolveResource(sibling), null);

    // Una unión de carpeta apunta fuera de la raíz sin privilegios (el hermano basta si falla).
    try {
      await symlink(outside, join(folder, 'enlace'), 'junction');
    } catch {
      return;
    }
    assert.equal(session.resolveResource('enlace/dentro.md'), null);
  });

  it('pendingCount cuenta los ficheros nuevos sin subir', async (t) => {
    const folder = await tempFolder(t);
    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());

    await session.write('a.md', bytes('a'));
    await session.write('b.md', bytes('b'));
    assert.equal(await session.pendingCount(), 2);
  });

  it('el motor alimenta el registro y fileStates', async (t) => {
    const folder = await tempFolder(t);
    const server = new MemoryServer();
    const session = await VaultSession.open(deps(folder, { transport: server, remoteFiles: 0 }));
    defer(t, () => session.close());

    await session.write('a.md', bytes('contenido'));
    session.notifyLocalChange('a.md');
    await session.syncNow();

    const log = await session.syncLog();
    assert.ok(log.some((entry) => entry.action === 'uploaded' && entry.path === 'a.md'));
    const state = (await session.syncFiles()).find((file) => file.path === 'a.md');
    assert.equal(state?.kind, 'synced');
    assert.equal(state?.version, 1);
  });

  it('sin transporte: syncLog vacío y syncFiles []', async (t) => {
    const folder = await tempFolder(t);
    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());
    assert.deepEqual(await session.syncFiles(), []);
    assert.deepEqual(await session.syncLog(), []);
  });

  it('syncLog espera a la carga y recupera el registro guardado', async (t) => {
    const folder = await tempFolder(t);
    await mkdir(join(folder, '.codice', 'local'), { recursive: true });
    const saved = [{ at: 7, action: 'downloaded', direction: 'down', path: 'viejo.md' }];
    await writeFile(journalPath(folder), JSON.stringify(saved), 'utf8');

    const session = await VaultSession.open(deps(folder));
    defer(t, () => session.close());
    assert.deepEqual(await session.syncLog(), saved);
  });

  it('close vuelca el registro aunque engine.stop() lance', async (t) => {
    const folder = await tempFolder(t);
    const server = new MemoryServer();
    const session = await VaultSession.open(deps(folder, { transport: server, remoteFiles: 0 }));
    defer(t, () => session.close());

    await session.write('a.md', bytes('contenido'));
    session.notifyLocalChange('a.md');
    await session.syncNow();

    const engine = (session as unknown as { engine: { stop: () => Promise<void> } }).engine;
    const originalStop = engine.stop.bind(engine);
    let first = true;
    engine.stop = async () => {
      if (first) {
        first = false;
        throw new Error('el motor no paró');
      }
      await originalStop();
    };

    await assert.rejects(session.close(), /el motor no paró/);
    const raw = await readFile(journalPath(folder), 'utf8');
    assert.ok((JSON.parse(raw) as unknown[]).length > 0);

    // Segunda llamada: ya para el motor de verdad y suelta los temporizadores.
    await session.close();
  });

  it('emite download-progress de la descarga inicial', async (t) => {
    const folder = await tempFolder(t);
    const server = new MemoryServer();
    server.seed('a.md', 'A');
    server.seed('b.md', 'B');
    server.seed('c.md', 'C');

    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const original = server.getChanges.bind(server);
    server.getChanges = async (since: number, limit?: number) => {
      await gate;
      return original(since, limit);
    };

    const session = await VaultSession.open(deps(folder, { transport: server, remoteFiles: 3 }));
    defer(t, () => session.close());

    const events: VaultEvent[] = [];
    session.on((event) => events.push(event));
    release();

    const finished = await waitUntil(
      () => events.some((event) => event.type === 'download-progress' && event.done === 3 && event.total === 3),
      5000,
    );
    assert.equal(finished, true);

    const progress = events.filter((event) => event.type === 'download-progress');
    assert.ok(progress.length >= 1);
    assert.equal(progress[0]?.total, 3);
    assert.equal(progress[progress.length - 1]?.done, 3);
  });

  it('download-progress termina en done === total aunque se descarguen menos ficheros', async (t) => {
    const folder = await tempFolder(t);
    const server = new MemoryServer();
    server.seed('a.md', 'A');
    server.seed('b.md', 'B');

    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const original = server.getChanges.bind(server);
    server.getChanges = async (since: number, limit?: number) => {
      await gate;
      return original(since, limit);
    };

    const session = await VaultSession.open(deps(folder, { transport: server, remoteFiles: 5 }));
    defer(t, () => session.close());

    const events: VaultEvent[] = [];
    session.on((event) => events.push(event));
    release();

    const finished = await waitUntil(
      () => events.some((event) => event.type === 'download-progress' && event.done === 5 && event.total === 5),
      5000,
    );
    assert.equal(finished, true);
  });
});
