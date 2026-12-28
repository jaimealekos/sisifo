// Pruebas del contrato de suite y de la comprobación de copias compartidas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import { SUITE_CONTRACT_VERSION } from '../src/suite-contract.ts';

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = resolve(here, '..', '..', 'scripts', 'check-copies.mjs');

/** Ficheros compartidos que `check-copies.mjs` espera encontrar (canónicas y copias). */
const SHARED_FILES = [
  'suite/src/suite-contract.ts',
  'gmail/desktop/src/suite-contract.ts',
  'memento/desktop/src/suite-contract.ts',
  'codice/desktop/src/suite-contract.ts',
  'todo/desktop/src/suite-contract.ts',
  'contactos/desktop/src/suite-contract.ts',
  'memento/desktop/src/app-lock.ts',
  'gmail/desktop/src/app-lock.ts',
  'codice/desktop/src/app-lock.ts',
  'todo/desktop/src/app-lock.ts',
  'contactos/desktop/src/app-lock.ts',
];

/** Ejecuta `check-copies.mjs` y devuelve su código de salida. */
function runCheck(root?: string): number {
  try {
    execFileSync(process.execPath, root === undefined ? [scriptPath] : [scriptPath, root], { stdio: 'pipe' });
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? 1;
  }
}

async function tempRoot(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sisifo-copies-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return root;
}

/** Crea todos los ficheros compartidos bajo `root` con el mismo contenido. */
async function writeCopies(root: string, content: string): Promise<void> {
  for (const file of SHARED_FILES) {
    const target = resolve(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

test('la versión del contrato de suite es la 1', () => {
  assert.equal(SUITE_CONTRACT_VERSION, 1);
});

test('las copias reales de los ficheros compartidos son idénticas', () => {
  assert.equal(runCheck(), 0);
});

test('la comprobación exige las copias de To-do', async (t) => {
  const root = await tempRoot(t);
  await writeCopies(root, 'export const SUITE_CONTRACT_VERSION = 1;\n');
  await rm(resolve(root, 'todo/desktop/src/suite-contract.ts'));
  await rm(resolve(root, 'todo/desktop/src/app-lock.ts'));

  assert.equal(runCheck(root), 1);
});

test('la comprobación exige las copias de Gmail', async (t) => {
  const root = await tempRoot(t);
  await writeCopies(root, 'export const SUITE_CONTRACT_VERSION = 1;\n');
  await rm(resolve(root, 'gmail/desktop/src/suite-contract.ts'));
  await rm(resolve(root, 'gmail/desktop/src/app-lock.ts'));

  assert.equal(runCheck(root), 1);
});

test('una copia alterada de Gmail hace fallar la comprobación', async (t) => {
  const root = await tempRoot(t);
  await writeCopies(root, 'export const SUITE_CONTRACT_VERSION = 1;\n');
  await writeFile(resolve(root, 'gmail/desktop/src/suite-contract.ts'), 'export const SUITE_CONTRACT_VERSION = 2;\n');

  assert.equal(runCheck(root), 1);
});

test('una copia alterada hace fallar la comprobación', async (t) => {
  const root = await tempRoot(t);
  await writeCopies(root, 'export const SUITE_CONTRACT_VERSION = 1;\n');
  await writeFile(resolve(root, 'codice/desktop/src/suite-contract.ts'), 'export const SUITE_CONTRACT_VERSION = 2;\n');

  assert.equal(runCheck(root), 1);
});

test('una copia alterada de To-do hace fallar la comprobación', async (t) => {
  const root = await tempRoot(t);
  await writeCopies(root, 'export const SUITE_CONTRACT_VERSION = 1;\n');
  await writeFile(resolve(root, 'todo/desktop/src/suite-contract.ts'), 'export const SUITE_CONTRACT_VERSION = 2;\n');

  assert.equal(runCheck(root), 1);
});
