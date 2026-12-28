// Pruebas del módulo de Codice: puertos simulados y carpetas temporales, sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { VaultRef } from '../../app/src/platform.ts';
import { AppLockedError } from '../src/app-lock.ts';
import { writeLink } from '../src/host/link.ts';
import { isErrorResult } from '../src/ipc-errors.ts';
import { createCodiceModule } from '../src/module.ts';
import type { CodiceIpcEvent, CodicePorts } from '../src/module-ports.ts';
import type { AppContext, AppStatus } from '../src/suite-contract.ts';
import { defer, removeDir } from '../../core/test/support/cleanup.ts';

type Handler = (event: CodiceIpcEvent, ...args: unknown[]) => unknown;
type OnListener = (event: CodiceIpcEvent, ...args: unknown[]) => void;

interface FakePorts {
  ports: CodicePorts;
  handlers: Map<string, Handler>;
  onListeners: Map<string, OnListener>;
  handledSchemes: string[];
}

/** Puertos simulados: guarda los canales registrados y anota el esquema del protocolo. */
function fakePorts(failOnceChannel?: string): FakePorts {
  const handlers = new Map<string, Handler>();
  const onListeners = new Map<string, OnListener>();
  const handledSchemes: string[] = [];
  let failed = false;
  return {
    handlers,
    onListeners,
    handledSchemes,
    ports: {
      ipcMain: {
        handle: (channel, listener) => {
          if (channel === failOnceChannel && !failed) {
            failed = true;
            throw new Error(`fallo simulado en ${channel}`);
          }
          if (handlers.has(channel)) {
            throw new Error(`Attempted to register a second handler for '${channel}'`);
          }
          handlers.set(channel, listener);
        },
        removeHandler: (channel) => {
          handlers.delete(channel);
        },
        on: (channel, listener) => {
          onListeners.set(channel, listener);
        },
        removeListener: (channel) => {
          onListeners.delete(channel);
        },
      },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openExternal: async () => {}, showItemInFolder: () => {} },
      powerMonitor: { on: () => {}, removeListener: () => {} },
    },
  };
}

interface FakeContext {
  ctx: AppContext;
  statuses: AppStatus[];
}

function fakeContext(dataDir: string, webContents: object, handledSchemes: string[]): FakeContext {
  const statuses: AppStatus[] = [];
  const ctx = {
    dataDir,
    assetsDir: dataDir,
    embedded: false,
    session: {
      protocol: {
        handle: (scheme: string) => {
          if (handledSchemes.includes(scheme)) {
            throw new Error(`Attempted to handle protocol ${scheme} more than once`);
          }
          handledSchemes.push(scheme);
        },
        unhandle: (scheme: string) => {
          const index = handledSchemes.indexOf(scheme);
          if (index === -1) {
            throw new Error(`Attempted to unhandle protocol ${scheme} that was not handled`);
          }
          handledSchemes.splice(index, 1);
        },
      },
    },
    webContents: () => webContents as never,
    window: () => null,
    windowAction: () => {},
    showApp: () => {},
    setStatus: (status: AppStatus) => {
      statuses.push(status);
    },
    setLoginItem: () => {},
  } as unknown as AppContext;
  return { ctx, statuses };
}

async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-module-'));
  defer(t, () => removeDir(folder));
  return folder;
}

/** Escribe settings.json con los vaults recientes: el módulo los toma como carpetas conocidas. */
async function writeRecentVaults(dataDir: string, refs: VaultRef[], serverUrl?: string): Promise<void> {
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ recentVaults: refs, serverUrl }), 'utf8');
}

/** Espera a que el último estado publicado sea `badge`; lanza si no llega a tiempo. */
async function waitForBadge(statuses: AppStatus[], badge: string, timeoutMs = 3000): Promise<AppStatus> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const last = statuses.at(-1);
    if (last?.badge === badge) return last;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`La insignia no llegó a «${badge}»; última: ${JSON.stringify(statuses.at(-1))}`);
}

test('un remitente ajeno se rechaza y no llega al manejador', async (t) => {
  const dir = await tempDir(t);
  const window = {};
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  await module.start(fakeContext(dir, window, fake.handledSchemes).ctx);

  const handler = fake.handlers.get('settings:load');
  assert.ok(handler !== undefined);

  const result = await handler({ sender: {} });
  assert.equal(isErrorResult(result), true);
  if (isErrorResult(result)) assert.match(result.__error.message, /rechazada/);
});

test('con el bloqueo ocupado no se registra nada', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: process.pid, holder: 'Sisifo', startedAt: 1 }));

  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  await assert.rejects(module.start(fakeContext(dir, {}, fake.handledSchemes).ctx), AppLockedError);

  assert.equal(fake.handlers.size, 0);
  assert.deepEqual(fake.handledSchemes, []);
});

test('dos módulos no comparten estado', async (t) => {
  const dirA = await tempDir(t);
  const dirB = await tempDir(t);
  const windowA = {};
  const windowB = {};
  const fakeA = fakePorts();
  const fakeB = fakePorts();
  const moduleA = createCodiceModule(fakeA.ports);
  const moduleB = createCodiceModule(fakeB.ports);
  defer(t, () => moduleA.stop());
  defer(t, () => moduleB.stop());

  await moduleA.start(fakeContext(dirA, windowA, fakeA.handledSchemes).ctx);
  await moduleB.start(fakeContext(dirB, windowB, fakeB.handledSchemes).ctx);
  assert.notEqual(moduleA, moduleB);

  const save = fakeA.handlers.get('settings:save');
  assert.ok(save !== undefined);
  await save({ sender: windowA }, { deviceName: 'Dispositivo-A' });

  const loadA = fakeA.handlers.get('settings:load');
  const loadB = fakeB.handlers.get('settings:load');
  assert.ok(loadA !== undefined && loadB !== undefined);
  const settingsA = (await loadA({ sender: windowA })) as { deviceName: string };
  const settingsB = (await loadB({ sender: windowB })) as { deviceName: string };

  assert.equal(settingsA.deviceName, 'Dispositivo-A');
  assert.notEqual(settingsB.deviceName, 'Dispositivo-A');
});

test('la insignia pasa a pending con cambios sin subir', async (t) => {
  const dir = await tempDir(t);
  const vault = join(dir, 'vault');
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, 'nota.md'), 'hola');
  // Puerto 1 de este equipo: nadie escucha, así que el cambio se queda sin subir.
  const serverUrl = 'http://127.0.0.1:1';
  await writeLink(vault, { serverUrl, vaultId: 'vault', vaultName: 'Vault' });
  const ref: VaultRef = { localId: 'v1', name: 'Vault', folder: vault, remoteVaultId: 'vault' };
  await writeRecentVaults(dir, [ref], serverUrl);

  const window = {};
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  const fakeCtx = fakeContext(dir, window, fake.handledSchemes);
  await module.start(fakeCtx.ctx);

  const open = fake.handlers.get('vault:open');
  assert.ok(open !== undefined);
  await open({ sender: window }, ref);

  const status = await waitForBadge(fakeCtx.statuses, 'pending');
  assert.match(status.detail, /cambios sin subir/);
});

test('un vault solo de este equipo no avisa de cambios sin subir', async (t) => {
  const dir = await tempDir(t);
  const vault = join(dir, 'vault');
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, 'nota.md'), 'hola');
  const ref: VaultRef = { localId: 'v1', name: 'Vault', folder: vault, remoteVaultId: null };
  await writeRecentVaults(dir, [ref]);

  const window = {};
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  const fakeCtx = fakeContext(dir, window, fake.handledSchemes);
  await module.start(fakeCtx.ctx);
  const open = fake.handlers.get('vault:open');
  assert.ok(open !== undefined);
  await open({ sender: window }, ref);

  await waitForBadge(fakeCtx.statuses, 'none');
  assert.ok(fakeCtx.statuses.every((status) => status.badge !== 'pending'));
});

test('la insignia refleja el conflicto y se limpia al resolverlo', async (t) => {
  const dir = await tempDir(t);
  const vault = join(dir, 'vault');
  await mkdir(vault, { recursive: true });
  const conflictPath = join(vault, 'nota (conflicto EQUIPO 2026-01-01 1200).md');
  await writeFile(conflictPath, 'copia');
  const empty = join(dir, 'vacio');
  await mkdir(empty, { recursive: true });
  const ref: VaultRef = { localId: 'v1', name: 'Vault', folder: vault, remoteVaultId: null };
  const refEmpty: VaultRef = { localId: 'v2', name: 'Vacío', folder: empty, remoteVaultId: null };
  await writeRecentVaults(dir, [ref, refEmpty]);

  const window = {};
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  const fakeCtx = fakeContext(dir, window, fake.handledSchemes);
  await module.start(fakeCtx.ctx);

  const open = fake.handlers.get('vault:open');
  assert.ok(open !== undefined);
  await open({ sender: window }, ref);
  await waitForBadge(fakeCtx.statuses, 'conflict');

  // El usuario resuelve el conflicto borrando la copia; abrir otro vault fuerza el recálculo.
  await rm(conflictPath);
  await open({ sender: window }, refEmpty);
  await waitForBadge(fakeCtx.statuses, 'none');
});

test('vault:open de una carpeta inaccesible avisa de VaultUnavailableError antes de leer el enlace', async (t) => {
  const dir = await tempDir(t);
  // Ruta imposible: Node la rechaza con ERR_INVALID_ARG_VALUE, no con ENOENT. Si la
  // comprobación de la carpeta no fuera antes de readLink, readLink lanzaría ese fallo.
  const ref: VaultRef = { localId: 'v1', name: 'Vault', folder: join(dir, 'invalida\u0000'), remoteVaultId: null };
  await writeRecentVaults(dir, [ref]);

  const window = {};
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  await module.start(fakeContext(dir, window, fake.handledSchemes).ctx);

  const open = fake.handlers.get('vault:open');
  assert.ok(open !== undefined);
  const result = await open({ sender: window }, ref);
  assert.equal(isErrorResult(result), true);
  if (!isErrorResult(result)) return;
  assert.equal(result.__error.name, 'VaultUnavailableError');
  assert.equal(result.__error.detail, 'la carpeta no existe o no se puede leer');
});

test('beforeQuit espera el ack solo del remitente correcto', async (t) => {
  const dir = await tempDir(t);
  const window = { send: () => {} };
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  await module.start(fakeContext(dir, window, fake.handledSchemes).ctx);

  let resolved = false;
  const quitting = module.beforeQuit().then(() => {
    resolved = true;
  });

  const listener = fake.onListeners.get('app:before-quit');
  assert.ok(listener !== undefined);

  // Un remitente ajeno no resuelve el ack.
  listener({ sender: {} });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(resolved, false);

  // El remitente de la vista de la app sí.
  listener({ sender: window });
  await quitting;
  assert.equal(resolved, true);
});

test('stop es idempotente y suelta el bloqueo', async (t) => {
  const dir = await tempDir(t);
  const fake = fakePorts();
  const module = createCodiceModule(fake.ports);
  defer(t, () => module.stop());
  await module.start(fakeContext(dir, {}, fake.handledSchemes).ctx);

  await module.stop();
  await module.stop();

  // El bloqueo quedó libre: otro módulo puede arrancar sobre los mismos datos.
  const other = createCodiceModule(fakePorts().ports);
  defer(t, () => other.stop());
  await other.start(fakeContext(dir, {}, fake.handledSchemes).ctx);
});

test('tras stop, otra instancia del módulo arranca en el mismo proceso sin manejadores duplicados', async (t) => {
  const dir = await tempDir(t);
  const window = {};
  const fake = fakePorts();
  const handledSchemes = fake.handledSchemes;
  const first = createCodiceModule(fake.ports);
  await first.start(fakeContext(dir, window, handledSchemes).ctx);
  assert.ok(fake.handlers.has('settings:load'));
  assert.deepEqual(handledSchemes, ['codice-vault']);

  await first.stop();
  await first.stop();
  assert.equal(fake.handlers.size, 0);
  assert.deepEqual(handledSchemes, []);

  const second = createCodiceModule(fake.ports);
  defer(t, () => second.stop());
  await second.start(fakeContext(dir, window, handledSchemes).ctx);
  assert.ok(fake.handlers.has('settings:load'));
  assert.deepEqual(handledSchemes, ['codice-vault']);
});

test('si start falla a medias, suelta bloqueo, canales y protocolo para el siguiente arranque', async (t) => {
  const dir = await tempDir(t);
  const fake = fakePorts('window:close');
  const handledSchemes = fake.handledSchemes;
  const broken = createCodiceModule(fake.ports);
  await assert.rejects(broken.start(fakeContext(dir, {}, handledSchemes).ctx), /fallo simulado/);
  assert.equal(fake.handlers.size, 0);
  assert.deepEqual(handledSchemes, []);

  const next = createCodiceModule(fake.ports);
  defer(t, () => next.stop());
  await next.start(fakeContext(dir, {}, handledSchemes).ctx);
  assert.ok(fake.handlers.has('settings:load'));
  assert.deepEqual(handledSchemes, ['codice-vault']);
});

test('workFolders: la carpeta del vault que se reabrirá; nada sin ajustes o sin reabrir', async (t) => {
  const dataDir = await tempDir(t);
  const module = createCodiceModule(fakePorts().ports);
  assert.deepEqual(await module.workFolders(dataDir), []);
  const refs: VaultRef[] = [
    { localId: 'a', name: 'Notas', folder: 'Z:\\vaults\\notas', remoteVaultId: null },
    { localId: 'b', name: 'Otro', folder: 'C:\\otro', remoteVaultId: null },
  ];
  await writeRecentVaults(dataDir, refs);
  assert.deepEqual(await module.workFolders(dataDir), ['Z:\\vaults\\notas']);
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ recentVaults: refs, reopenLastVault: false }), 'utf8');
  assert.deepEqual(await module.workFolders(dataDir), []);
});
