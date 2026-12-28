import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { NodeIndexStore } from '../../../src/adapters/node/index-store.ts';
import type { IndexEntry } from '../../../src/types.ts';

async function makeFile(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'codice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'index.json');
}

function entry(id: string, over: Partial<IndexEntry> = {}): IndexEntry {
  return { id, path: `${id}.md`, version: 1, hash: '', size: 0, mtime: 0, ...over };
}

function ids(snapshot: { entries: IndexEntry[] }): string[] {
  return snapshot.entries.map((e) => e.id).sort();
}

describe('NodeIndexStore', () => {
  it('load sin fichero devuelve el índice vacío', async (t) => {
    const store = new NodeIndexStore(await makeFile(t));
    assert.deepEqual(await store.load(), { cursor: 0, entries: [] });
  });

  it('commit aplica put, remove y cursor y persiste para otra instancia', async (t) => {
    const file = await makeFile(t);
    const store = new NodeIndexStore(file);

    await store.commit({ put: [entry('a'), entry('b'), entry('c')], cursor: 5 });
    await store.commit({ put: [entry('d')], remove: ['b'], cursor: 9 });

    const snapshot = await store.load();
    assert.equal(snapshot.cursor, 9);
    assert.deepEqual(ids(snapshot), ['a', 'c', 'd']);

    const other = await new NodeIndexStore(file).load();
    assert.equal(other.cursor, 9);
    assert.deepEqual(ids(other), ['a', 'c', 'd']);
  });

  it('JSON no válido lanza el error de índice dañado', async (t) => {
    const file = await makeFile(t);
    await writeFile(file, '{ no es json', 'utf8');
    await assert.rejects(() => new NodeIndexStore(file).load(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(error.message.includes('índice local dañado'));
      assert.ok(error.message.includes(file));
      return true;
    });
  });

  it('format distinto de 1 también es índice dañado', async (t) => {
    const file = await makeFile(t);
    await writeFile(file, JSON.stringify({ format: 2, cursor: 0, entries: [] }), 'utf8');
    await assert.rejects(() => new NodeIndexStore(file).load(), /índice local dañado/);
  });

  it('50 commit concurrentes se aplican todos', async (t) => {
    const store = new NodeIndexStore(await makeFile(t));
    await Promise.all(
      Array.from({ length: 50 }, (_, i) => store.commit({ put: [entry(`id-${i}`)], cursor: i })),
    );
    const snapshot = await store.load();
    assert.equal(snapshot.entries.length, 50);
    assert.equal(snapshot.cursor, 49);
  });

  it('si la escritura falla, deshace la memoria y no deja temporal', async (t) => {
    const file = await makeFile(t);
    const store = new NodeIndexStore(file);
    await store.commit({ put: [entry('a')], cursor: 1 });

    // El destino pasa a ser una carpeta no vacía: el rename del temporal falla.
    await rm(file, { force: true });
    await mkdir(file, { recursive: true });
    await writeFile(join(file, 'ocupado'), 'x', 'utf8');
    await assert.rejects(() => store.commit({ put: [entry('b')], cursor: 2 }));

    // Se repara el destino y se comprueba que 'b' no quedó en memoria ni el temporal en disco.
    await rm(file, { recursive: true, force: true });
    await store.commit({ put: [entry('c')], cursor: 3 });
    const snapshot = await store.load();
    assert.deepEqual(ids(snapshot), ['a', 'c']);
    assert.equal(snapshot.cursor, 3);
    assert.deepEqual(await readdir(dirname(file)), ['index.json']);
  });
});
