import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { applyPendingRestore, patientRename, restoreReady } from '../src/backup/apply.ts';
import { createBackupSession } from '../src/backup/session.ts';
import type { BackupSessionDeps } from '../src/backup/session.ts';

let base: string;
let dataRoot: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sisifo-session-'));
  dataRoot = join(base, 'datos');
  mkdirSync(join(dataRoot, 'To-do'), { recursive: true });
  writeFileSync(join(dataRoot, 'To-do', 'settings.json'), '{"a":1}');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function session(overrides: Partial<BackupSessionDeps> = {}) {
  const zip = join(base, 'copia.zip');
  return createBackupSession({
    available: true,
    dataRoot,
    documentsDir: join(base, 'Documentos'),
    suiteVersion: '1.0.0',
    now: () => Date.UTC(2026, 11, 28, 12),
    freeSpace: async () => Number.MAX_SAFE_INTEGER,
    workFolders: async () => [],
    flush: async () => [],
    relocate: async () => {},
    stopApps: async () => {},
    showFailure: async () => {},
    askTarget: async () => zip,
    askSource: async () => zip,
    onProgress: () => {},
    restart: async () => {},
    log: () => {},
    ...overrides,
  });
}

test('copiar, elegir y restaurar deja la restauración lista y reinicia', async () => {
  let restarts = 0;
  const backup = session({ restart: async () => void restarts++ });
  assert.equal((await backup.create(false)).status, 'done');
  writeFileSync(join(dataRoot, 'To-do', 'settings.json'), '{"a":2}');
  assert.equal((await backup.choose()).status, 'ready');
  assert.equal(await backup.restore(), '');
  assert.equal(restarts, 1);
  assert.equal(restoreReady(dataRoot), true);
  assert.equal(applyPendingRestore(dataRoot).status, 'restored');
  assert.equal(readFileSync(join(dataRoot, 'To-do', 'settings.json'), 'utf8'), '{"a":1}');
  assert.equal(restoreReady(dataRoot), false);
});

test('cancelar los diálogos no escribe nada', async () => {
  const backup = session({ askTarget: async () => null, askSource: async () => null });
  assert.deepEqual(await backup.create(false), { status: 'cancelled' });
  assert.deepEqual(await backup.choose(), { status: 'cancelled' });
  assert.equal(existsSync(join(base, 'copia.zip')), false);
});

test('restaurar sin haber elegido copia no reinicia', async () => {
  const backup = session({ restart: async () => assert.fail('no debe reiniciar') });
  assert.notEqual(await backup.restore(), '');
});

test('una sola operación a la vez', async () => {
  let release: (value: string | null) => void = () => {};
  const backup = session({ askTarget: () => new Promise((resolve) => (release = resolve)) });
  const first = backup.create(false);
  assert.equal((await backup.choose()).status, 'error');
  release(null);
  assert.equal((await first).status, 'cancelled');
});

test('en la demostración no se copia ni se restaura', async () => {
  const backup = session({ available: false });
  assert.equal((await backup.create(true)).status, 'error');
  assert.equal((await backup.choose()).status, 'error');
});

test('una carpeta de trabajo ilegible se cuenta como error, no como excepción', async () => {
  const backup = session({ workFolders: async () => Promise.reject(new Error('sin red')) });
  assert.deepEqual(await backup.create(false), { status: 'error', message: 'sin red' });
});

test('una extracción sin marca no está lista: puede ser de otra instancia', () => {
  mkdirSync(`${dataRoot}.restaurando`);
  assert.equal(restoreReady(dataRoot), false);
});

test('el cambio de nombre espera a que se suelte la carpeta y no insiste con otros errores', () => {
  let calls = 0;
  const fail = (code: string) => Object.assign(new Error(code), { code });
  patientRename(5000, () => {
    if (++calls < 3) throw fail('EPERM');
  })('a', 'b');
  assert.equal(calls, 3);
  calls = 0;
  const missing = patientRename(5000, () => {
    calls++;
    throw fail('ENOENT');
  });
  assert.throws(() => missing('a', 'b'));
  assert.equal(calls, 1);
});

test('si una app no para, no se coloca nada, se avisa y se reinicia con los datos de antes', async () => {
  const notes = join(base, 'Notas');
  mkdirSync(notes);
  writeFileSync(join(notes, 'a.md'), 'nota');
  const events: string[] = [];
  const backup = session({
    workFolders: async () => [{ app: 'Codice', path: notes }],
    stopApps: () => Promise.reject(new Error('Codice no paró')),
    showFailure: async (message) => void events.push(message),
    restart: async () => void events.push('reinicio'),
  });
  assert.equal((await backup.create(false)).status, 'done');
  rmSync(notes, { recursive: true });
  await backup.choose();
  await backup.restore();
  assert.match(events[0] ?? '', /Codice no paró/);
  assert.equal(events[1], 'reinicio');
  assert.equal(existsSync(notes), false);
  assert.equal(restoreReady(dataRoot), false);
});
