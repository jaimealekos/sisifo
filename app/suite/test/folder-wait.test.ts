// Pruebas de la espera de carpetas de trabajo al arrancar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FOLDER_RETRY_SCHEDULE_MS, findMissingFolders, nextRetryAt } from '../src/folder-wait.ts';

test('los reintentos son al minuto y a los 3 minutos del arranque', () => {
  assert.deepEqual(FOLDER_RETRY_SCHEDULE_MS, [60_000, 180_000]);
});

test('nextRetryAt: primer punto del calendario posterior a ahora; null si no quedan', () => {
  const launched = 1_000_000;
  assert.equal(nextRetryAt(launched, launched + 2_000), launched + 60_000);
  assert.equal(nextRetryAt(launched, launched + 60_000), launched + 180_000);
  assert.equal(nextRetryAt(launched, launched + 61_000), launched + 180_000);
  assert.equal(nextRetryAt(launched, launched + 180_000), null);
  assert.equal(nextRetryAt(launched, launched + 500_000), null);
});

test('findMissingFolders: distingue carpeta, fichero e inexistente en el disco real', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sisifo-folders-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'fichero.txt');
  await writeFile(file, 'x');
  const missing = join(dir, 'no-existe');
  assert.deepEqual(await findMissingFolders([dir, file, missing]), [file, missing]);
  assert.deepEqual(await findMissingFolders([]), []);
});

test('findMissingFolders: una comprobación colgada cuenta como inaccesible al llegar al tope', async () => {
  const hang = (): Promise<boolean> => new Promise(() => {});
  const started = Date.now();
  assert.deepEqual(await findMissingFolders(['Z:\\colgada'], hang, 30), ['Z:\\colgada']);
  assert.ok(Date.now() - started < 2000);
});

test('findMissingFolders: un fallo de la sonda cuenta como inaccesible', async () => {
  const probe = async (folder: string): Promise<boolean> => {
    if (folder === 'mal') throw new Error('EACCES');
    return true;
  };
  assert.deepEqual(await findMissingFolders(['bien', 'mal'], probe), ['mal']);
});
