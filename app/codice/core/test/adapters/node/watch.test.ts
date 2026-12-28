import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { watchVault } from '../../../src/adapters/node/watch.ts';
import { defer, removeDir } from '../../support/cleanup.ts';

const DEBOUNCE_MS = 50;

async function makeRoot(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'codice-'));
  defer(t, () => removeDir(root));
  return root;
}

function wait(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

describe('watchVault', () => {
  it('llama a onChange una sola vez con la ruta de vault', async (t) => {
    const root = await makeRoot(t);
    const calls: string[] = [];
    const stop = watchVault(root, (p) => calls.push(p), DEBOUNCE_MS);
    defer(t, stop);

    await wait(50);
    await writeFile(join(root, 'Nota.md'), 'hola', 'utf8');
    await writeFile(join(root, 'Nota.md'), 'hola otra vez', 'utf8');
    await wait(300);

    assert.deepEqual(calls, ['Nota.md']);
  });

  it('escribir en .trash/ no llama a onChange', async (t) => {
    const root = await makeRoot(t);
    const calls: string[] = [];
    const stop = watchVault(root, (p) => calls.push(p), DEBOUNCE_MS);
    defer(t, stop);

    await mkdir(join(root, '.trash'), { recursive: true });
    await wait(150);
    calls.length = 0;
    await writeFile(join(root, '.trash', 'x.md'), 'hola', 'utf8');
    await wait(300);

    assert.deepEqual(calls, []);
  });

  it('la función devuelta deja de vigilar', async (t) => {
    const root = await makeRoot(t);
    const calls: string[] = [];
    const stop = watchVault(root, (p) => calls.push(p), DEBOUNCE_MS);
    defer(t, stop);

    await wait(50);
    await writeFile(join(root, 'uno.md'), 'x', 'utf8');
    await wait(200);
    assert.deepEqual(calls, ['uno.md']);

    stop();
    await writeFile(join(root, 'dos.md'), 'y', 'utf8');
    await wait(200);
    assert.deepEqual(calls, ['uno.md']);
  });
});
