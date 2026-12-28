import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { FileSyncState, SyncLogEntry } from '@codice/core';
import type { VaultRef } from '../../app/src/platform.ts';
import { createPlatform, entriesToMap } from '../src/renderer/platform-bridge.ts';

// `createPlatform` lee la versión de la app al construirse: se le da un valor de prueba.
(globalThis as Record<string, unknown>).__APP_VERSION__ = '0.0.0-test';

interface Call {
  channel: string;
  args: unknown[];
}

/** Sustituye `window.codiceBridge` durante la prueba. */
function stubBridge(answers: Record<string, unknown>): { calls: Call[] } {
  const calls: Call[] = [];
  const bridge = {
    invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
      calls.push({ channel, args });
      return answers[channel] ?? null;
    },
    on: (): (() => void) => () => {},
  };
  Object.defineProperty(globalThis, 'window', {
    value: { codiceBridge: bridge },
    configurable: true,
    writable: true,
  });
  return { calls };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

const REF: VaultRef = { localId: 'v1', name: 'Cuaderno', folder: null, remoteVaultId: 'cuaderno' };
const LOG: SyncLogEntry[] = [{ at: 1, action: 'uploaded', direction: 'up', path: 'a.md' }];
const FILES: FileSyncState[] = [{ path: 'a.md', kind: 'synced', size: 3, version: 1 }];

describe('platform-bridge', () => {
  it('entriesToMap convierte las entradas planas del IPC en el Map de VaultHost', () => {
    const map = entriesToMap([
      ['a.md', { size: 3, mtime: 100 }],
      ['.codice/local/index.json', { size: 10, mtime: 200 }],
    ]);
    assert.equal(map.size, 2);
    assert.deepEqual(map.get('a.md'), { size: 3, mtime: 100 });
    assert.deepEqual(map.get('.codice/local/index.json'), { size: 10, mtime: 200 });
    assert.equal(map.get('no-existe.md'), undefined);
  });

  it('syncLog y syncFiles cruzan por el puente con el localId', async () => {
    const { calls } = stubBridge({
      'vault:status': 'idle',
      'vault:sync-log': LOG,
      'vault:sync-files': FILES,
    });
    const host = await createPlatform().openVault(REF);

    assert.deepEqual(await host.syncLog(), LOG);
    assert.deepEqual(await host.syncFiles(), FILES);
    assert.deepEqual(calls.find((call) => call.channel === 'vault:sync-log')?.args, ['v1']);
    assert.deepEqual(calls.find((call) => call.channel === 'vault:sync-files')?.args, ['v1']);

    await host.close();
  });

  it('deleteRemoteVault invoca remote:delete con el nombre', async () => {
    const { calls } = stubBridge({});
    await createPlatform().deleteRemoteVault('Cuaderno');
    assert.deepEqual(calls, [{ channel: 'remote:delete', args: ['Cuaderno'] }]);
  });
});
