// Pruebas de los datos portátiles (carpeta `datos` junto a Sisifo.exe).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { INSTALLED_MARKER, migrateLegacyData, portableDataRoot, resolveDataLocation } from '../src/portable.ts';

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sisifo-portable-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

function write(file: string, content: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

test('portableDataRoot: carpeta datos junto al ejecutable', () => {
  assert.equal(portableDataRoot('C:\\sisifo\\apps\\sisifo\\Sisifo.exe'), join('C:\\sisifo\\apps\\sisifo', 'datos'));
});

test('sin marca del instalador es portátil, tenga o no datos', async (t) => {
  const dir = await tempDir(t);
  const exe = join(dir, 'Sisifo.exe');
  assert.deepEqual(resolveDataLocation(exe, 'C:\\local'), { root: join(dir, 'datos'), installed: false });
});

test('con la marca del instalador los datos van a %LOCALAPPDATA%, fuera de la carpeta que se borra', async (t) => {
  const dir = await tempDir(t);
  const exe = join(dir, 'Sisifo.exe');
  write(join(dir, INSTALLED_MARKER), '');
  assert.deepEqual(resolveDataLocation(exe, 'C:\\local'), {
    root: join('C:\\local', 'Sisifo', 'datos'),
    installed: true,
  });
  assert.throws(() => resolveDataLocation(exe, undefined), /LOCALAPPDATA/);
});

test('migra las carpetas de %APPDATA% sin cachés ni bloqueos', async (t) => {
  const dir = await tempDir(t);
  const legacy = join(dir, 'appdata');
  const root = join(dir, 'sisifo', 'datos');
  write(join(legacy, 'Sisifo', 'settings.json'), '{"a":1}');
  write(join(legacy, 'Sisifo', 'Cache', 'x'), 'cache');
  write(join(legacy, 'Sisifo', 'Local Storage', 'leveldb', 'f'), 'ls');
  write(join(legacy, 'Memento', 'settings.json'), '{}');
  write(join(legacy, 'Memento', 'app.lock'), '123');
  write(join(legacy, 'Otra', 'x'), 'no');

  const result = migrateLegacyData(legacy, root, ['Sisifo', 'Memento', 'Codice']);
  assert.deepEqual(result.copied, ['Sisifo', 'Memento']);
  assert.equal(readFileSync(join(root, 'Sisifo', 'settings.json'), 'utf8'), '{"a":1}');
  assert.ok(existsSync(join(root, 'Sisifo', 'Local Storage', 'leveldb', 'f')));
  assert.ok(!existsSync(join(root, 'Sisifo', 'Cache')));
  assert.ok(!existsSync(join(root, 'Memento', 'app.lock')));
  assert.ok(!existsSync(join(root, 'Otra')));
  assert.ok(!existsSync(`${root}.migrando`));
  // Los originales quedan intactos.
  assert.ok(existsSync(join(legacy, 'Sisifo', 'Cache', 'x')));
});

test('con la carpeta datos ya creada no migra nada (no pisa los datos portátiles)', async (t) => {
  const dir = await tempDir(t);
  const legacy = join(dir, 'appdata');
  const root = join(dir, 'datos');
  write(join(legacy, 'Sisifo', 'settings.json'), 'viejo');
  write(join(root, 'Sisifo', 'settings.json'), 'nuevo');
  assert.deepEqual(migrateLegacyData(legacy, root, ['Sisifo']).copied, []);
  assert.equal(readFileSync(join(root, 'Sisifo', 'settings.json'), 'utf8'), 'nuevo');
});

test('sin nada en %APPDATA% no crea la carpeta (la crearán las apps)', async (t) => {
  const dir = await tempDir(t);
  const root = join(dir, 'datos');
  assert.deepEqual(migrateLegacyData(join(dir, 'vacio'), root, ['Sisifo']).copied, []);
  assert.ok(!existsSync(root));
});
