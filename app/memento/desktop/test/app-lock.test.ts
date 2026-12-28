// Pruebas del bloqueo de datos: carpeta temporal y dependencias simuladas, sin Electron.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { acquireAppLock, AppLockedError, type LockDeps } from '../src/app-lock.ts';

async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'app-lock-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

/** Dependencias simuladas: el proceso propio es `pid` y solo están vivos los de `alive`. */
function deps(pid: number, alive: readonly number[] = []): LockDeps {
  const living = new Set(alive);
  return {
    pid,
    isAlive: (other) => living.has(other),
    now: () => 1000,
  };
}

test('una carpeta libre queda bloqueada con los datos propios', async (t) => {
  const dir = await tempDir(t);
  const lock = await acquireAppLock(dir, 'Memento', deps(100));
  t.after(async () => {
    await lock.release();
  });

  const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
  assert.deepEqual(info, { pid: 100, holder: 'Memento', startedAt: 1000 });
});

test('un bloqueo de un proceso vivo rechaza con AppLockedError con pid y holder', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: 4242, holder: 'Memento', startedAt: 1 }));

  await assert.rejects(acquireAppLock(dir, 'Codice', deps(100, [4242])), (error: unknown) => {
    assert.ok(error instanceof AppLockedError);
    assert.equal(error.name, 'AppLockedError');
    assert.equal(error.pid, 4242);
    assert.equal(error.holder, 'Memento');
    assert.match(error.message, /en uso por Memento \(PID 4242\)/);
    return true;
  });
});

test('un bloqueo de un proceso muerto se recupera', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: 4242, holder: 'Memento', startedAt: 1 }));

  const lock = await acquireAppLock(dir, 'Codice', deps(100));
  t.after(async () => {
    await lock.release();
  });

  const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
  assert.equal(info.pid, 100);
  assert.equal(info.holder, 'Codice');
});

test('un JSON corrupto se trata como libre', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'app.lock'), 'esto no es JSON');

  const lock = await acquireAppLock(dir, 'Memento', deps(100));
  t.after(async () => {
    await lock.release();
  });

  const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
  assert.equal(info.pid, 100);
});

test('release es idempotente', async (t) => {
  const dir = await tempDir(t);
  const lock = await acquireAppLock(dir, 'Memento', deps(100));

  await lock.release();
  await lock.release();

  await assert.rejects(readFile(join(dir, 'app.lock'), 'utf8'));
});

test('release no borra un bloqueo ajeno', async (t) => {
  const dir = await tempDir(t);
  const lock = await acquireAppLock(dir, 'Memento', deps(100));
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: 999, holder: 'Codice', startedAt: 2 }));

  await lock.release();

  const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
  assert.equal(info.pid, 999);
});

test('release no borra un lock ajeno creado entre dos release', async (t) => {
  const dir = await tempDir(t);
  const lock = await acquireAppLock(dir, 'Memento', deps(100));
  await lock.release();
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: 999, holder: 'Codice', startedAt: 2 }));

  await lock.release();

  const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
  assert.equal(info.pid, 999);
});

test('el listener de exit se registra al bloquear y se quita al soltar', async (t) => {
  const dir = await tempDir(t);
  const before = process.listenerCount('exit');
  const lock = await acquireAppLock(dir, 'Memento', deps(100));

  assert.equal(process.listenerCount('exit'), before + 1);
  await lock.release();
  assert.equal(process.listenerCount('exit'), before);
});

test('isAlive por defecto considera vivo un proceso con EPERM', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: 4242, holder: 'Memento', startedAt: 1 }));

  const originalKill = process.kill;
  process.kill = ((() => {
    const error = new Error('operation not permitted') as NodeJS.ErrnoException;
    error.code = 'EPERM';
    throw error;
  }) as typeof process.kill);
  t.after(() => {
    process.kill = originalKill;
  });

  await assert.rejects(acquireAppLock(dir, 'Codice'), (error: unknown) => {
    assert.ok(error instanceof AppLockedError);
    assert.equal(error.pid, 4242);
    return true;
  });
});

test('un pid no positivo se trata como corrupto', async (t) => {
  const dir = await tempDir(t);
  for (const badPid of [0, -7]) {
    await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: badPid, holder: 'Memento', startedAt: 1 }));

    const lock = await acquireAppLock(dir, 'Memento', deps(100));
    const info = JSON.parse(await readFile(join(dir, 'app.lock'), 'utf8'));
    assert.equal(info.pid, 100);
    await lock.release();
  }
});

test('un lock vivo que aparece durante la reclamación rechaza con AppLockedError', async (t) => {
  const dir = await tempDir(t);
  const lockPath = join(dir, 'app.lock');
  await writeFile(lockPath, JSON.stringify({ pid: 4242, holder: 'Memento', startedAt: 1 }));

  let injected = false;
  const racing: LockDeps = {
    pid: 100,
    isAlive: (pid) => {
      if (pid === 4242 && !injected) {
        injected = true;
        // Otro proceso repone un lock vivo justo después de nuestra lectura y antes del rename.
        writeFileSync(lockPath, JSON.stringify({ pid: 7777, holder: 'Codice', startedAt: 2 }));
        return false;
      }
      return pid === 7777;
    },
    now: () => 1000,
  };

  await assert.rejects(acquireAppLock(dir, 'Codice', racing), (error: unknown) => {
    assert.ok(error instanceof AppLockedError);
    assert.equal(error.pid, 7777);
    return true;
  });
});
