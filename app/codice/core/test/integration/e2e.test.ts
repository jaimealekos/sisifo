// Prueba de integración de extremo a extremo: dos clientes reales del núcleo
// (NodeVaultFs + NodeIndexStore + HttpTransport + createSyncEngine) contra el
// binario real de codice-server en modo dev. Ver docs/ARQUITECTURA.md (sección
// Integración) y el contrato. Sin red externa.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  createSyncEngine,
  createVault,
  HttpTransport,
  NetworkError,
  VaultUnavailableError,
} from '../../src/index.ts';
import { NodeIndexStore, NodeVaultFs } from '../../src/adapters/node/index.ts';
import type { IndexEntry, SyncEngine, SyncEngineConfig, SyncEvent } from '../../src/types.ts';
import { defer, removeDir, type CleanupTarget } from '../support/cleanup.ts';

const execFileAsync = promisify(execFile);
const encoder = new TextEncoder();
const decoder = new TextDecoder();
// core/test/integration/ -> raíz del repositorio -> server/
const serverDir = fileURLToPath(new URL('../../../server', import.meta.url));

/** Mensaje de omisión si Go no está instalado; null si sí lo está. */
async function goMissing(): Promise<string | null> {
  try {
    await execFileAsync('go', ['version']);
    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Go no está disponible, se omite la prueba de integración: ${detail}`;
  }
}

const goUnavailable = await goMissing();

/** Puerto libre de 127.0.0.1 (se cierra en cuanto se conoce). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') {
        probe.close(() => reject(new Error('no se pudo obtener un puerto libre')));
        return;
      }
      const port = address.port;
      probe.close(() => resolve(port));
    });
  });
}

/** Espera a que /whoami responda o agota el tiempo. */
async function waitForServer(baseUrl: string, logs: () => string): Promise<void> {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/whoami`, { headers: { 'X-Codice-Device': 'e2e' } });
      if (res.ok) return;
    } catch {
      // El servidor aún no escucha.
    }
    await delay(100);
  }
  throw new Error(`el servidor no respondió en 20 s. Registro:\n${logs()}`);
}

async function stopServer(child: ChildProcess | null): Promise<void> {
  if (child === null || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([new Promise((done) => child.once('exit', done)), delay(3000)]);
  if (child.exitCode === null && child.signalCode === null && child.pid !== undefined) {
    try {
      process.kill(child.pid, 'SIGKILL');
    } catch {
      // Ya había terminado.
    }
    await new Promise((done) => child.once('exit', done));
  }
}

interface Client {
  readonly name: string;
  readonly root: string;
  readonly fs: NodeVaultFs;
  readonly index: NodeIndexStore;
  readonly transport: HttpTransport;
  readonly engine: SyncEngine;
}

describe('e2e: núcleo contra codice-server en modo dev', { skip: goUnavailable ?? false }, () => {
  let tempRoot = '';
  let dataDir = '';
  let binary = '';
  let devAddr = '';
  let baseUrl = '';
  let server: ChildProcess | null = null;
  const serverLogs: string[] = [];
  let vaultCounter = 0;

  /** Arranca el servidor (ya compilado) con el mismo puerto y datos. */
  async function startServer(): Promise<void> {
    server = spawn(binary, [], {
      env: {
        ...process.env,
        CODICE_MODE: 'dev',
        CODICE_DATA: dataDir,
        CODICE_DEV_ADDR: devAddr,
        CODICE_STATIC: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout?.on('data', (chunk: Buffer) => serverLogs.push(chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => serverLogs.push(chunk.toString()));
    await waitForServer(baseUrl, () => serverLogs.join(''));
  }

  before(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'codice-e2e-'));
    dataDir = join(tempRoot, 'data');
    binary = join(tempRoot, 'codice-server.exe');
    await execFileAsync('go', ['build', '-o', binary, './cmd/codice-server'], { cwd: serverDir });
    const port = await freePort();
    devAddr = `127.0.0.1:${port}`;
    baseUrl = `http://${devAddr}/api/v1`;
    await startServer();
  });

  // El contexto de la suite no expone `after`: este objetivo lo puentea para
  // registrar las limpiezas con el ayudante LIFO.
  const suiteCleanup: CleanupTarget = { after: (fn) => after(fn) };
  defer(suiteCleanup, async () => {
    if (tempRoot !== '') await removeDir(tempRoot);
  });
  defer(suiteCleanup, async () => {
    await stopServer(server);
    server = null;
  });

  async function newVault(): Promise<string> {
    vaultCounter += 1;
    const name = `e2e-${vaultCounter}`;
    await createVault({ baseUrl, device: 'setup' }, name);
    return name;
  }

  async function makeClient(
    name: string,
    vault: string,
    dir: string,
    config: Partial<SyncEngineConfig> = {},
  ): Promise<Client> {
    const root = join(dir, `vault-${name}`);
    await mkdir(root, { recursive: true });
    const fs = new NodeVaultFs(root);
    const index = new NodeIndexStore(join(dir, `index-${name}.json`));
    const transport = new HttpTransport({ baseUrl, vault, device: name });
    const engine = createSyncEngine({ fs, index, transport, config: { deviceName: name, ...config } });
    return { name, root, fs, index, transport, engine };
  }

  async function makeClients(
    t: TestContext,
    vault: string,
    config: Partial<SyncEngineConfig> = {},
  ): Promise<{ a: Client; b: Client }> {
    const dir = await mkdtemp(join(tmpdir(), 'codice-e2e-clients-'));
    const a = await makeClient('A', vault, dir, config);
    const b = await makeClient('B', vault, dir, config);
    defer(t, () => removeDir(dir));
    defer(t, () => a.engine.stop());
    defer(t, () => b.engine.stop());
    return { a, b };
  }

  async function writeText(client: Client, path: string, content: string): Promise<void> {
    await client.fs.write(path, encoder.encode(content));
  }

  async function readText(client: Client, path: string): Promise<string> {
    return decoder.decode(await client.fs.read(path));
  }

  async function entryAt(client: Client, path: string): Promise<IndexEntry | undefined> {
    const snapshot = await client.index.load();
    return snapshot.entries.find((entry) => entry.path === path);
  }

  function conflictPaths(client: Client): Promise<string[]> {
    return client.fs.list().then((list) => [...list.keys()].filter((path) => path.includes('conflicto')));
  }

  /** Todos los contenidos de los ficheros (sin `.trash/`) como texto. */
  async function allContents(client: Client): Promise<string[]> {
    const list = [...(await client.fs.list()).keys()].filter((path) => !path.startsWith('.trash/'));
    return Promise.all(list.map((path) => readText(client, path)));
  }

  /** Espera hasta que `check` se cumpla o se agote el tiempo. */
  async function waitUntil(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await check()) return true;
      await delay(50);
    }
    return false;
  }

  it('(a) crear en A aparece en B con el mismo contenido', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Nota.md', 'hola\n');
    await a.engine.syncNow();
    await b.engine.syncNow();

    assert.equal(await readText(b, 'Nota.md'), 'hola\n');
    const entry = await entryAt(a, 'Nota.md');
    assert.ok(entry);
    const versions = await a.transport.listVersions(entry.id);
    assert.equal(versions.length, 1);
    assert.equal(versions[0]?.version, 1);
  });

  it('(b) editar en B llega a A', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Nota.md', 'base');
    await a.engine.syncNow();
    await b.engine.syncNow();
    assert.equal(await readText(b, 'Nota.md'), 'base');

    await writeText(b, 'Nota.md', 'editado en B');
    await b.engine.syncNow();
    await a.engine.syncNow();

    assert.equal(await readText(a, 'Nota.md'), 'editado en B');
    assert.equal(await readText(b, 'Nota.md'), 'editado en B');
  });

  it('(c) ediciones concurrentes en líneas distintas se fusionan en ambos', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Nota.md', 'linea1\nlinea2');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await writeText(a, 'Nota.md', 'A1\nlinea2');
    await writeText(b, 'Nota.md', 'linea1\nB2');
    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    assert.equal(await readText(a, 'Nota.md'), 'A1\nB2');
    assert.equal(await readText(b, 'Nota.md'), 'A1\nB2');
  });

  it('(d) misma línea: copia de conflicto y nada perdido', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Nota.md', 'linea1\nlinea2');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await writeText(a, 'Nota.md', 'A1\nlinea2');
    await writeText(b, 'Nota.md', 'B1\nlinea2');
    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    assert.equal(await readText(a, 'Nota.md'), 'A1\nlinea2');
    assert.equal(await readText(b, 'Nota.md'), 'A1\nlinea2');
    const conflictsB = await conflictPaths(b);
    assert.equal(conflictsB.length, 1);
    const conflictPath = conflictsB[0];
    assert.ok(conflictPath);
    assert.equal(await readText(b, conflictPath), 'B1\nlinea2');
    const conflictsA = await conflictPaths(a);
    assert.equal(conflictsA.length, 1);
    assert.equal(await readText(a, conflictsA[0] ?? ''), 'B1\nlinea2');
  });

  it('(e) renombrar en A se aplica como renombrado en B (mismo id)', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'a/Nota.md', 'hola');
    await a.engine.syncNow();
    await b.engine.syncNow();
    const before = await entryAt(a, 'a/Nota.md');
    assert.ok(before);

    await a.fs.move('a/Nota.md', 'b/Nota.md');
    await a.engine.syncNow();
    await b.engine.syncNow();

    assert.equal(await a.fs.stat('a/Nota.md'), null);
    assert.equal(await b.fs.stat('a/Nota.md'), null);
    assert.equal(await readText(b, 'b/Nota.md'), 'hola');
    const after = await entryAt(b, 'b/Nota.md');
    assert.equal(after?.id, before.id);

    const versions = await b.transport.listVersions(before.id);
    assert.equal(versions[0]?.path, 'b/Nota.md');
    assert.equal(versions[1]?.path, 'a/Nota.md');
  });

  it('(f) borrar en A deja el fichero en .trash de B', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Borrar.md', 'adios');
    await writeText(a, 'Queda.md', 'sigo');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await rm(join(a.root, 'Borrar.md'));
    await a.engine.syncNow();
    await b.engine.syncNow();

    assert.equal(await b.fs.stat('Borrar.md'), null);
    assert.equal(await readText(b, '.trash/Borrar.md'), 'adios');
    assert.equal(await readText(b, 'Queda.md'), 'sigo');
  });

  it('(g) el servidor guarda la copia legible del vault', async (t) => {
    const vault = await newVault();
    const { a } = await makeClients(t, vault);

    await writeText(a, 'Mirror/Nota.md', 'v1');
    await a.engine.syncNow();
    const mirror = join(dataDir, 'vaults', vault, 'Mirror', 'Nota.md');
    assert.equal(await readFile(mirror, 'utf8'), 'v1');

    await writeText(a, 'Mirror/Nota.md', 'v2');
    await a.engine.syncNow();
    assert.equal(await readFile(mirror, 'utf8'), 'v2');
  });

  it('(h) misma ruta creada a la vez en A y B no pierde contenido', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Diario/2026-10-05.md', 'contenido A');
    await writeText(b, 'Diario/2026-10-05.md', 'contenido B');

    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    for (const client of [a, b]) {
      const joined = (await allContents(client)).join('\n');
      assert.ok(joined.includes('contenido A'), `${client.name} perdió el contenido de A`);
      assert.ok(joined.includes('contenido B'), `${client.name} perdió el contenido de B`);
    }
  });

  it('(i) borrado masivo se frena y se aplica tras confirmar', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    const names = Array.from({ length: 25 }, (_, index) => `n${index}.md`);
    for (const name of names) await writeText(a, name, `c-${name}`);
    await a.engine.syncNow();
    await b.engine.syncNow();

    for (const name of names) await a.fs.trash(name);
    const events: SyncEvent[] = [];
    const off = a.engine.on((event) => events.push(event));
    const report = await a.engine.syncNow();
    off();

    assert.equal(report.deletesBlocked, 25);
    assert.equal(a.engine.status, 'blocked');
    const mass = events.filter((event) => event.type === 'mass-delete');
    assert.equal(mass.length, 1);
    const massEvent = events.find(
      (event): event is Extract<SyncEvent, { type: 'mass-delete' }> => event.type === 'mass-delete',
    );
    assert.ok(massEvent);
    assert.equal(massEvent.paths.length, 25);

    // Nada se ha borrado en el servidor ni en B.
    assert.equal(await b.fs.stat('n0.md') !== null, true);
    await b.engine.syncNow();
    assert.equal(await readText(b, 'n0.md'), 'c-n0.md');

    // Tras confirmar, los borrados llegan al servidor y a B.
    a.engine.confirmDeletes();
    await a.engine.syncNow();
    await b.engine.syncNow();
    assert.equal(await b.fs.stat('n0.md'), null);
    assert.equal(await readText(b, '.trash/n0.md'), 'c-n0.md');
  });

  it('(j) vault de A vaciado por fuera rechaza y B no pierde nada', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault);

    await writeText(a, 'Nota.md', 'importante');
    await a.engine.syncNow();
    await b.engine.syncNow();
    const entry = await entryAt(a, 'Nota.md');
    assert.ok(entry);

    for (const name of await readdir(a.root)) {
      await rm(join(a.root, name), { recursive: true, force: true });
    }

    await assert.rejects(a.engine.syncNow(), VaultUnavailableError);
    assert.equal(a.engine.status, 'error');

    const versions = await a.transport.listVersions(entry.id);
    assert.equal(versions[0]?.deleted, false);
    assert.equal(await readText(b, 'Nota.md'), 'importante');
  });

  it('(k) reinicio del servidor con cambios pendientes no duplica versiones', async (t) => {
    const vault = await newVault();
    const { a, b } = await makeClients(t, vault, { retryBaseMs: 5000, retryMaxMs: 5000 });

    await writeText(a, 'Nota.md', 'v1');
    await a.engine.syncNow();
    await b.engine.syncNow();

    await stopServer(server);
    server = null;
    await writeText(a, 'Nota.md', 'v2');
    await assert.rejects(a.engine.syncNow(), NetworkError);

    await startServer();
    await a.engine.syncNow();
    await b.engine.syncNow();

    const entry = await entryAt(a, 'Nota.md');
    assert.ok(entry);
    const versions = await a.transport.listVersions(entry.id);
    assert.equal(versions.length, 2);
    assert.equal(versions[0]?.version, 2);
    assert.equal(await readText(b, 'Nota.md'), 'v2');
  });

  it('(l) en tiempo real, editar en A llega a B por WebSocket en menos de 10 s', async (t) => {
    const vault = await newVault();
    const dir = await mkdtemp(join(tmpdir(), 'codice-e2e-realtime-'));
    const config: Partial<SyncEngineConfig> = { pushDebounceMs: 100, pullDebounceMs: 100, pollIntervalMs: 60000 };
    const a = await makeClient('A', vault, dir, config);
    const b = await makeClient('B', vault, dir, config);
    defer(t, () => removeDir(dir));
    defer(t, () => a.engine.stop());
    defer(t, () => b.engine.stop());

    await a.engine.start();
    await b.engine.start();
    // Da tiempo a que se abran los dos WebSocket antes de editar.
    await delay(500);

    const began = Date.now();
    await writeText(a, 'Tiempo real.md', 'hola');
    a.engine.notifyLocalChange();

    const arrived = await waitUntil(async () => (await b.fs.stat('Tiempo real.md')) !== null, 10000);
    assert.equal(arrived, true, 'B no recibió el fichero en 10 s por el aviso WebSocket');
    assert.ok(Date.now() - began < 10000);
    assert.equal(await readText(b, 'Tiempo real.md'), 'hola');
  });
});
