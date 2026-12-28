// Pruebas del plan de compilación: qué se copia y qué paquetes se instalan.
// Sin red ni ficheros: solo la forma del plan.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { buildPlan, COPY_EXCLUDES, copyJobs, PACKAGES } from './build-plan.mjs';

const SOURCE = 'C:/repos/sisifo';
const TARGET = 'C:/sisifo/build/sisifo-suite';

test('copyJobs copia el repo entero a la raíz de compilación', () => {
  const jobs = copyJobs(SOURCE, TARGET);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].name, 'sisifo');
  assert.equal(jobs[0].source, path.resolve(SOURCE));
  assert.equal(jobs[0].target, path.resolve(TARGET));
});

test('la copia excluye node_modules, .git, out y dist', () => {
  const [job] = copyJobs(SOURCE, TARGET);
  assert.deepEqual(job.excludes, COPY_EXCLUDES);
  assert.notEqual(job.excludes, COPY_EXCLUDES);
  assert.deepEqual(COPY_EXCLUDES, ['node_modules', '.git', 'out', 'dist']);
});

test('el plan instala los paquetes de las cinco apps y de la suite, una sola vez', () => {
  const { packages } = buildPlan(SOURCE, TARGET);
  assert.deepEqual(packages, PACKAGES);
  assert.equal(new Set(packages).size, packages.length);
  for (const expected of [
    'gmail/app',
    'gmail/desktop',
    'memento/desktop',
    'codice/desktop',
    'todo/core',
    'todo/app',
    'todo/desktop',
    'contactos/core',
    'contactos/app',
    'contactos/desktop',
    'suite',
    'suite/rail',
    'suite-ui',
  ]) {
    assert.ok(packages.includes(expected), `falta ${expected}`);
  }
  assert.ok(packages.indexOf('gmail/desktop') < packages.indexOf('memento/core'));
});

test('buildPlan combina copia e instalación', () => {
  const plan = buildPlan(SOURCE, TARGET);
  assert.equal(plan.copyJobs.length, 1);
  assert.ok(plan.packages.length > 0);
});
