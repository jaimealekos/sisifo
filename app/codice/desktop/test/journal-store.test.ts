import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SyncLogEntry } from '@codice/core';
import { JournalFileStore } from '../src/host/journal-store.ts';

async function tempFile(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'codice-journal-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  return join(folder, '.codice', 'local', 'sync-log.json');
}

function captureConsoleError(): { calls: unknown[][]; restore: () => void } {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  return {
    calls,
    restore: () => {
      console.error = original;
    },
  };
}

const ENTRY: SyncLogEntry = {
  at: 1700000000000,
  action: 'uploaded',
  direction: 'up',
  path: 'notas/a.md',
  bytes: 4,
  detail: 'subido',
};

describe('JournalFileStore', () => {
  it('sin fichero devuelve []', async (t) => {
    const store = new JournalFileStore(await tempFile(t));
    assert.deepEqual(await store.load(), []);
  });

  it('guarda y recupera las entradas (ida y vuelta)', async (t) => {
    const file = await tempFile(t);
    const store = new JournalFileStore(file);
    await store.save([ENTRY, { at: 2, action: 'cycle-end', direction: 'none' }]);
    assert.deepEqual(await store.load(), [ENTRY, { at: 2, action: 'cycle-end', direction: 'none' }]);
    assert.match(await readFile(file, 'utf8'), /"action":"uploaded"/);
  });

  it('JSON corrupto → [] y aviso por consola', async (t) => {
    const file = await tempFile(t);
    const store = new JournalFileStore(file);
    await store.save([]);
    await writeFile(file, 'no es json', 'utf8');

    const capture = captureConsoleError();
    try {
      assert.deepEqual(await store.load(), []);
      assert.equal(capture.calls.length, 1);
    } finally {
      capture.restore();
    }
  });

  it('una lista con entradas inválidas conserva las válidas y avisa cuántas descarta', async (t) => {
    const file = await tempFile(t);
    const store = new JournalFileStore(file);
    await store.save([]);
    await writeFile(file, JSON.stringify([ENTRY, { hola: true }, { at: 1 }]), 'utf8');

    const capture = captureConsoleError();
    try {
      assert.deepEqual(await store.load(), [ENTRY]);
      assert.equal(capture.calls.length, 1);
      assert.match(String(capture.calls[0]?.[0]), /2 entradas inválidas/);
    } finally {
      capture.restore();
    }
  });

  it('JSON válido que no es una lista → [] y aviso por consola', async (t) => {
    const file = await tempFile(t);
    const store = new JournalFileStore(file);
    await store.save([]);
    await writeFile(file, '{"hola":true}', 'utf8');

    const capture = captureConsoleError();
    try {
      assert.deepEqual(await store.load(), []);
      assert.equal(capture.calls.length, 1);
    } finally {
      capture.restore();
    }
  });
});
