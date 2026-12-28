import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { IDBFactory } from 'fake-indexeddb';
import { OpfsVaultFs } from '@codice/core/browser';
import type { DeviceSettings, VaultEvent, VaultRef } from '@codice/app/platform';
import { openPwaVault } from '../src/vault-host.ts';
import { MemoryServer } from '../../core/test/support/memory-server.ts';
import { createMemoryRoot, encode, type MemoryDirHandle } from '../../core/test/support/memory-opfs.ts';

let counter = 0;

function ref(over: Partial<VaultRef> = {}): VaultRef {
  counter += 1;
  return { localId: `v${counter}`, name: 'Cuaderno', folder: null, remoteVaultId: 'cuaderno', ...over };
}

async function waitUntil(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(25);
  }
  return check();
}

function settings(over: Partial<DeviceSettings> = {}): DeviceSettings {
  return {
    deviceName: 'iPhone',
    serverUrl: 'https://codice.example',
    colorMode: 'dark',
    defaultView: 'edit',
    zoom: 100,
    readableLineLength: true,
    spellcheck: true,
    recentVaults: [],
    reopenLastVault: true,
    ...over,
  };
}

async function vaultDir(root: MemoryDirHandle, localId: string): Promise<MemoryDirHandle> {
  const vaults = await root.getDirectoryHandle('vaults');
  return vaults.getDirectoryHandle(localId);
}

describe('openPwaVault', () => {
  it('con OPFS e índice vacíos descarga los ficheros del servidor en vaults/<localId>/', async () => {
    const server = new MemoryServer();
    server.seed('a.md', 'uno');
    server.seed('Diario/b.md', 'dos');
    server.seed('c.md', 'tres');
    const root = createMemoryRoot();
    const r = ref();
    const host = await openPwaVault(r, settings(), { root, idb: new IDBFactory(), transport: server });
    try {
      await host.syncNow();
      const fs = new OpfsVaultFs(await vaultDir(root, r.localId));
      assert.deepEqual([...await fs.list().then((m) => m.keys())].sort(), ['Diario/b.md', 'a.md', 'c.md']);
      assert.deepEqual(await fs.read('a.md'), encode('uno'));
    } finally {
      await host.close();
    }
  });

  it('write + notifyLocalChange + syncNow sube el fichero al servidor', async () => {
    const server = new MemoryServer();
    const root = createMemoryRoot();
    const host = await openPwaVault(ref(), settings(), { root, idb: new IDBFactory(), transport: server });
    try {
      await host.write('nota.md', encode('hola'));
      host.notifyLocalChange('nota.md');
      await host.syncNow();
      assert.deepEqual(server.livePaths(), ['nota.md']);
      assert.deepEqual(await server.getBlob(server.fileByPath('nota.md')?.hash ?? ''), encode('hola'));
    } finally {
      await host.close();
    }
  });

  it('syncLog y syncFiles reflejan el motor y el registro', async () => {
    const server = new MemoryServer();
    const host = await openPwaVault(ref(), settings(), {
      root: createMemoryRoot(),
      idb: new IDBFactory(),
      transport: server,
    });
    try {
      await host.write('nota.md', encode('hola'));
      host.notifyLocalChange('nota.md');
      await host.syncNow();

      const log = await host.syncLog();
      assert.ok(log.some((entry) => entry.action === 'uploaded' && entry.path === 'nota.md'));

      const state = (await host.syncFiles()).find((file) => file.path === 'nota.md');
      assert.equal(state?.kind, 'synced');
      assert.equal(state?.version, 1);
    } finally {
      await host.close();
    }
  });

  it('sin vincular: syncFiles devuelve [] y no hay entradas de motor', async () => {
    const host = await openPwaVault(ref({ remoteVaultId: null }), settings(), {
      root: createMemoryRoot(),
      idb: new IDBFactory(),
    });
    try {
      assert.deepEqual(await host.syncFiles(), []);
      assert.deepEqual(await host.syncLog(), []);
    } finally {
      await host.close();
    }
  });

  it('resourceUrl apunta al service worker con la ruta codificada', async () => {
    const server = new MemoryServer();
    const host = await openPwaVault(ref({ localId: 'abc' }), settings(), {
      root: createMemoryRoot(),
      idb: new IDBFactory(),
      transport: server,
    });
    try {
      assert.equal(host.resourceUrl('Diario/hoy.png'), '/vault-file/abc/Diario%2Fhoy.png');
    } finally {
      await host.close();
    }
  });

  it('sin OPFS lanza un error claro', async () => {
    await assert.rejects(
      () => openPwaVault(ref(), settings(), { idb: new IDBFactory(), transport: new MemoryServer() }),
      /El almacenamiento del navegador no está disponible/,
    );
  });

  it('con índice vacío emite download-progress con el total de ficheros remotos', async () => {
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

    const host = await openPwaVault(ref(), settings(), {
      root: createMemoryRoot(),
      idb: new IDBFactory(),
      transport: server,
      remoteFiles: 3,
    });
    try {
      const events: VaultEvent[] = [];
      host.on((event) => events.push(event));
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
    } finally {
      await host.close();
    }
  });
});
