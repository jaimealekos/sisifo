// Pruebas de la lógica de versions.json: sello de git y formato que consume el rail.
// Sin red: git se sustituye por una función inyectada.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectVersions, gitStamp, REPO_NAMES } from './versions.mjs';

/** `run` falso que responde según el subcomando de git. */
function fakeGit({ branch = 'main', commit = 'abc1234', status = '' } = {}) {
  return (_repoDir, args) => {
    if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return `${branch}\n`;
    if (args[0] === 'rev-parse' && args[1] === '--short') return `${commit}\n`;
    if (args[0] === 'status') return status;
    throw new Error(`Comando git inesperado: ${args.join(' ')}`);
  };
}

test('gitStamp devuelve rama, commit corto y sin cambios', () => {
  assert.deepEqual(gitStamp('C:/repo', fakeGit()), { branch: 'main', commit: 'abc1234', dirty: false });
});

test('gitStamp marca dirty cuando git status trae cambios', () => {
  const stamp = gitStamp('C:/repo', fakeGit({ status: ' M src/app.ts\n?? nuevo.txt\n' }));
  assert.equal(stamp.dirty, true);
});

test('gitStamp envuelve el fallo de git con el repositorio', () => {
  const run = () => {
    throw new Error('not a git repository');
  };
  assert.throws(() => gitStamp('C:/roto', run), /C:\/roto.*not a git repository/);
});

test('collectVersions sella el repo sisifo con la fecha dada', () => {
  const now = () => new Date('2026-10-10T08:30:00.000Z');
  const versions = collectVersions('C:/repos/sisifo', { run: fakeGit({ branch: 'dev', commit: 'deadbee' }), now });
  assert.equal(versions.builtAt, '2026-10-10T08:30:00.000Z');
  assert.deepEqual(REPO_NAMES, ['sisifo']);
  assert.deepEqual(versions.repos, [{ name: 'sisifo', branch: 'dev', commit: 'deadbee', dirty: false }]);
});

test('collectVersions lee git en la raíz indicada', () => {
  const seen = [];
  const run = (repoDir, args) => {
    seen.push(repoDir);
    return fakeGit()(repoDir, args);
  };
  collectVersions('C:/repos/sisifo', { run, now: () => new Date(0) });
  assert.ok(seen.length > 0);
  for (const dir of seen) assert.equal(dir, 'C:/repos/sisifo');
});
