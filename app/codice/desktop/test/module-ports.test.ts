// Pruebas del puerto ipcMain: removeListener quita la misma envoltura registrada.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpcMainPort } from '../src/module-ports.ts';
import type { ElectronIpcMainLike } from '../src/module-ports.ts';

type Listener = (event: unknown, ...args: unknown[]) => void;

function fakeIpcMain(): { ipcMain: ElectronIpcMainLike; listeners(channel: string): Listener[] } {
  const listeners = new Map<string, Listener[]>();
  const ipcMain: ElectronIpcMainLike = {
    handle: () => {},
    removeHandler: () => {},
    on: (channel, listener) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener);
      listeners.set(channel, list);
    },
    removeListener: (channel, listener) => {
      const list = listeners.get(channel) ?? [];
      listeners.set(
        channel,
        list.filter((candidate) => candidate !== listener),
      );
    },
  };
  return { ipcMain, listeners: (channel) => listeners.get(channel) ?? [] };
}

test('on envuelve el oyente y removeListener quita la envoltura exacta', () => {
  const fake = fakeIpcMain();
  const port = createIpcMainPort(fake.ipcMain);
  const received: unknown[][] = [];
  const listener = (event: unknown, ...args: unknown[]): void => {
    received.push([event, ...args]);
  };
  port.on('app:before-quit', listener);
  assert.equal(fake.listeners('app:before-quit').length, 1);

  fake.listeners('app:before-quit')[0]?.({ sender: 'ventana' }, 42);
  assert.deepEqual(received, [[{ sender: 'ventana' }, 42]]);

  port.removeListener('app:before-quit', listener);
  assert.equal(fake.listeners('app:before-quit').length, 0);
  port.removeListener('app:before-quit', listener);
  assert.equal(fake.listeners('app:before-quit').length, 0);
});
