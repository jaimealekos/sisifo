// Pruebas de las claves de registro y del ejecutor de reg.exe inyectado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPABILITIES_KEY,
  REGISTERED_APPLICATIONS_KEY,
  applyFileAssociations,
  associationOperations,
  regArgs,
  removeFileAssociations,
  removalOperations,
  syncFileAssociations,
  type RegExecutor,
} from '../src/windows-integration.ts';

const EXE = 'C:\\sisifo\\apps\\sisifo\\Sisifo.exe';

function recordingRunner(code: number | ((args: readonly string[]) => number) = 0) {
  const calls: string[][] = [];
  const run: RegExecutor = (args) => {
    calls.push([...args]);
    return typeof code === 'function' ? code(args) : code;
  };
  return { calls, run };
}

test('escribir asocia .ics, .vcf y mailto con el ejecutable y lo anuncia a Windows', async () => {
  const { calls, run } = recordingRunner();
  await applyFileAssociations(EXE, run);

  const joined = calls.map((args) => args.join(' '));
  assert.ok(joined.some((line) => line.includes('HKCU\\Software\\Classes\\Sisifo.ics\\shell\\open\\command')));
  const command = calls.find((args) => args.includes('HKCU\\Software\\Classes\\Sisifo.ics\\shell\\open\\command'));
  assert.deepEqual(command, [
    'add',
    'HKCU\\Software\\Classes\\Sisifo.ics\\shell\\open\\command',
    '/ve',
    '/t',
    'REG_SZ',
    '/d',
    `"${EXE}" "%1"`,
    '/f',
  ]);
  assert.ok(joined.some((line) => line.includes('HKCU\\Software\\Classes\\Sisifo.vcf')));
  assert.ok(joined.some((line) => line.includes('HKCU\\Software\\Classes\\Sisifo.mailto')));
  assert.ok(
    joined.some((line) =>
      line.includes('HKCU\\Software\\Classes\\.ics\\OpenWithProgids /v Sisifo.ics /t REG_SZ'),
    ),
  );
  assert.ok(joined.some((line) => line.includes(`HKCU\\Software\\RegisteredApplications /v Sisifo /t REG_SZ /d Software\\Sisifo\\Capabilities`)));
  assert.ok(joined.some((line) => line.includes(`${CAPABILITIES_KEY}\\FileAssociations /v .ics /t REG_SZ /d Sisifo.ics`)));
  assert.ok(joined.some((line) => line.includes(`${CAPABILITIES_KEY}\\UrlAssociations /v mailto /t REG_SZ /d Sisifo.mailto`)));
  assert.ok(joined.some((line) => line.includes('Sisifo.mailto /v URL Protocol /t REG_SZ')));
  for (const args of calls) {
    assert.equal(args[1]!.startsWith('HKCU\\Software\\Classes\\mailto'), false);
    assert.equal(args[0], 'add');
    assert.equal(args.includes('/f'), true);
  }
});

test('admite una ruta con apóstrofo y rechaza una con comillas', async () => {
  const { calls, run } = recordingRunner(0);
  await syncFileAssociations(true, "C:\\Apps\\O'Brien\\Sisifo.exe", run);
  assert.ok(calls.some((args) => args.join(' ').includes("O'Brien")));
  await assert.rejects(syncFileAssociations(true, 'C:\\a"b\\Sisifo.exe', run));
});

test('borrar solo toca las claves y valores de Sísifo', async () => {
  const { calls, run } = recordingRunner(1);
  await removeFileAssociations(run);
  const joined = calls.map((args) => args.join(' '));
  assert.ok(
    joined.some((line) =>
      line.includes(`delete ${REGISTERED_APPLICATIONS_KEY} /v Sisifo /f`),
    ),
  );
  assert.ok(
    joined.some((line) =>
      line.includes('delete HKCU\\Software\\Classes\\.ics\\OpenWithProgids /v Sisifo.ics /f'),
    ),
  );
  assert.ok(joined.some((line) => line.includes('delete HKCU\\Software\\Classes\\Sisifo.ics /f')));
  assert.ok(joined.some((line) => line.includes('delete HKCU\\Software\\Sisifo /f')));
  for (const args of calls) {
    assert.equal(args[0], 'delete');
    assert.notEqual(args[1], 'HKCU\\Software\\Classes\\.ics');
    assert.notEqual(args[1], 'HKCU\\Software\\Classes\\.vcf');
    assert.notEqual(args[1], 'HKCU\\Software\\Classes\\mailto');
    if (args[1] === REGISTERED_APPLICATIONS_KEY) assert.ok(args.includes('/v'));
  }
});

test('el interruptor sincroniza altas y bajas', async () => {
  const on = recordingRunner();
  await syncFileAssociations(true, EXE, on.run);
  assert.ok(on.calls.length > 0);
  assert.ok(on.calls.every((args) => args[0] === 'add'));

  const off = recordingRunner(1);
  await syncFileAssociations(false, EXE, off.run);
  assert.ok(off.calls.length > 0);
  assert.ok(off.calls.every((args) => args[0] === 'delete'));
});

test('un alta fallida se notifica y las bajas de claves ausentes se toleran', async () => {
  const failing = recordingRunner(5);
  await assert.rejects(() => applyFileAssociations(EXE, failing.run), /reg\.exe.*5/);
  const missing = recordingRunner(1);
  await assert.doesNotReject(() => removeFileAssociations(missing.run));
  const badDelete = recordingRunner(5);
  await assert.rejects(() => removeFileAssociations(badDelete.run), /reg\.exe.*5/);
});

test('las operaciones y sus argumentos describen exactamente las claves', () => {
  const ops = associationOperations(EXE);
  assert.ok(ops.some((op) => op.op === 'set' && op.key === 'HKCU\\Software\\RegisteredApplications' && op.name === 'Sisifo'));
  assert.ok(ops.some((op) => op.op === 'set' && op.key.endsWith('\\OpenWithProgids') && op.name === 'Sisifo.vcf'));
  assert.ok(regArgs(ops[0]!).includes('add'));
  const removals = removalOperations();
  assert.ok(removals.some((op) => op.op === 'deleteKey' && op.key === 'HKCU\\Software\\Classes\\Sisifo.mailto'));
  assert.throws(() => associationOperations('C:\\mal"o.exe'), /no es válida/);
});
