// Cambio de carpetas al arrancar: un corte o un fallo en cualquier paso deja los datos de antes o
// los nuevos, nunca una mezcla.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { applyAlone, applyPendingRestore } from '../src/backup/apply.ts';

const PREVIOUS = 'datos.anterior-2026-05-03';

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sisifo-cambio-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

function put(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

/** Datos de antes, extracción lista y unos datos anteriores de otra restauración. */
function pending(t: TestContext): string {
  const base = tempDir(t);
  put(base, {
    'datos/a.txt': 'antes',
    'datos/Sisifo/Partitions/p': 'sesión',
    'datos/Sisifo/Local State': 'llave',
    'datos.restaurando/a.txt': 'nuevo',
    'datos.restaurando/listo': PREVIOUS,
    'datos.anterior-2020-01-01/viejo.txt': 'viejo',
  });
  return base;
}

/** Comprueba que `datos` es entero lo de antes o entero lo nuevo, con su navegador, y sin restos. */
function assertConsistent(base: string): 'antes' | 'nuevo' {
  const data = join(base, 'datos');
  const value = readFileSync(join(data, 'a.txt'), 'utf8') as 'antes' | 'nuevo';
  assert.equal(readFileSync(join(data, 'Sisifo', 'Partitions', 'p'), 'utf8'), 'sesión');
  assert.equal(readFileSync(join(data, 'Sisifo', 'Local State'), 'utf8'), 'llave');
  assert.ok(!existsSync(join(data, 'listo')));
  assert.ok(!existsSync(join(base, 'datos.restaurando')));
  if (value === 'nuevo') {
    assert.deepEqual(readdirSync(base).sort(), ['datos', PREVIOUS]);
    assert.equal(readFileSync(join(base, PREVIOUS, 'a.txt'), 'utf8'), 'antes');
  }
  return value;
}

/**
 * Aplica con un fallo en el cambio de nombre número `failAt` (0: ninguno) y devuelve una foto del
 * disco antes y después de cada cambio: es lo que quedaría si se cortara ahí.
 */
function run(t: TestContext, failAt: number) {
  const base = pending(t);
  const cuts: string[] = [];
  const cut = (): void => {
    const copy = tempDir(t);
    cpSync(base, copy, { recursive: true });
    cuts.push(copy);
  };
  let calls = 0;
  const result = applyPendingRestore(join(base, 'datos'), {
    rename: (from, to) => {
      cut();
      if (++calls === failAt) throw new Error('EPERM');
      renameSync(from, to);
      cut();
    },
  });
  return { base, cuts, calls, result };
}

test('sin fallos: los datos nuevos, el navegador de antes y una sola copia anterior', (t) => {
  const { base, result } = run(t, 0);
  assert.deepEqual(result, { status: 'restored', previousDir: join(base, PREVIOUS), warnings: [] });
  assert.equal(assertConsistent(base), 'nuevo');
  assert.deepEqual(applyPendingRestore(join(base, 'datos')), { status: 'none' });
});

test('si falla cualquier cambio de nombre se arranca con los datos de antes', (t) => {
  const total = run(t, 0).calls;
  assert.equal(total, 4);
  for (let failAt = 1; failAt <= total; failAt++) {
    const { base, result } = run(t, failAt);
    assert.equal(result.status, 'rolled-back', `fallo en el cambio ${failAt}`);
    assert.equal(assertConsistent(base), 'antes', `fallo en el cambio ${failAt}`);
    assert.ok(existsSync(join(base, 'datos.anterior-2020-01-01')));
  }
});

test('un corte antes o después de cualquier cambio, también al deshacer, no mezcla datos', (t) => {
  for (let failAt = 0; failAt <= 4; failAt++) {
    for (const [index, copy] of run(t, failAt).cuts.entries()) {
      applyPendingRestore(join(copy, 'datos'));
      assert.doesNotThrow(() => assertConsistent(copy), `fallo ${failAt}, corte ${index}`);
    }
  }
});

test('un corte con la marca puesta en los datos nuevos se termina al arrancar', (t) => {
  const base = tempDir(t);
  put(base, {
    'datos/a.txt': 'nuevo',
    'datos/listo': PREVIOUS,
    [`${PREVIOUS}/a.txt`]: 'antes',
    [`${PREVIOUS}/Sisifo/Partitions/p`]: 'sesión',
    [`${PREVIOUS}/Sisifo/Local State`]: 'llave',
    'datos.anterior-2020-01-01/viejo.txt': 'viejo',
  });
  assert.equal(applyPendingRestore(join(base, 'datos')).status, 'restored');
  assert.equal(assertConsistent(base), 'nuevo');
});

test('una extracción sin marca se borra y los datos no se tocan', (t) => {
  const base = tempDir(t);
  put(base, { 'datos/a.txt': 'antes', 'datos.restaurando/a.txt': 'a medias', 'datos.restaurando/listo.tmp': PREVIOUS });
  assert.deepEqual(applyPendingRestore(join(base, 'datos')), { status: 'discarded', leftFolders: [], usedFolders: [] });
  assert.deepEqual(readdirSync(base), ['datos']);
  assert.equal(readFileSync(join(base, 'datos', 'a.txt'), 'utf8'), 'antes');
});

test('una marca que señala fuera no se aplica, y se avisa', (t) => {
  const base = tempDir(t);
  put(base, { 'datos/a.txt': 'antes', 'datos.restaurando/listo': '../fuera' });
  assert.equal(applyPendingRestore(join(base, 'datos')).status, 'rolled-back');
  assert.deepEqual(readdirSync(base), ['datos']);
});

test('si tras un corte algo ha creado otros datos, no se borran los de antes ni los nuevos', (t) => {
  const base = tempDir(t);
  put(base, {
    'datos/a.txt': 'creado después del corte',
    'datos.restaurando/a.txt': 'nuevo',
    'datos.restaurando/listo': PREVIOUS,
    [`${PREVIOUS}/a.txt`]: 'antes',
  });
  const result = applyPendingRestore(join(base, 'datos'));
  assert.ok(result.status === 'restored' && result.previousDir === join(base, PREVIOUS));
  const read = (name: string): string => readFileSync(join(base, name, 'a.txt'), 'utf8');
  assert.deepEqual([read('datos'), read(PREVIOUS), read(`${PREVIOUS}-2`)], ['nuevo', 'antes', 'creado después del corte']);
});

test('con la marca ilegible y sin datos, vuelven los datos anteriores más recientes', (t) => {
  const base = tempDir(t);
  put(base, {
    'datos.restaurando/a.txt': 'nuevo',
    'datos.restaurando/listo': '\0\0\0\0',
    'datos.anterior-2020-01-01/a.txt': 'viejo',
    [`${PREVIOUS}/a.txt`]: 'antes',
  });
  applyPendingRestore(join(base, 'datos'));
  assert.equal(readFileSync(join(base, 'datos', 'a.txt'), 'utf8'), 'antes');
  assert.ok(existsSync(join(base, 'datos.anterior-2020-01-01')));
});

test('con la marca ilegible y nada más en disco, se usa lo extraído', (t) => {
  const base = tempDir(t);
  put(base, { 'datos.restaurando/a.txt': 'nuevo', 'datos.restaurando/listo': '\0\0' });
  assert.equal(applyPendingRestore(join(base, 'datos')).status, 'restored');
  assert.equal(readFileSync(join(base, 'datos', 'a.txt'), 'utf8'), 'nuevo');
});

test('un corte al extraer borra las carpetas provisionales apuntadas y ninguna otra', (t) => {
  const base = tempDir(t);
  const targets = [join(base, 'Notas.restaurando'), join(base, 'Mías')];
  put(base, {
    'datos/a.txt': 'antes',
    'datos.restaurando/listo.carpetas': JSON.stringify({ provisional: targets, placed: [join(base, 'Puestas')], original: [join(base, 'Mías')] }),
    'Notas.restaurando/a.md': 'a medias',
    'Mías/b.md': 'del usuario',
    'Puestas/c.md': 'restaurada',
  });
  assert.deepEqual(applyPendingRestore(join(base, 'datos')), {
    status: 'discarded',
    leftFolders: [join(base, 'Puestas')],
    usedFolders: [join(base, 'Mías')],
  });
  assert.deepEqual(readdirSync(base).sort(), ['Mías', 'Puestas', 'datos']);
});

test('si los datos no pueden volver a su sitio, lanza', (t) => {
  const base = pending(t);
  let calls = 0;
  assert.throws(
    () =>
      applyPendingRestore(join(base, 'datos'), {
        rename: (from, to) => {
          if (++calls > 1) throw new Error('EPERM');
          renameSync(from, to);
        },
      }),
    /EPERM/,
  );
  assert.equal(applyPendingRestore(join(base, 'datos')).status, 'restored');
  assert.equal(assertConsistent(base), 'nuevo');
});

test('con la marca ilegible y datos nuevos vacíos, los anteriores se apartan y otra restauración no los borra', (t) => {
  const base = tempDir(t);
  put(base, {
    'datos/a.txt': 'vacío',
    'datos.restaurando/a.txt': 'nuevo',
    'datos.restaurando/listo': '\0\0',
    [`${PREVIOUS}/a.txt`]: 'antes',
  });
  const kept = join(base, `${PREVIOUS}-conservados`);
  const result = applyPendingRestore(join(base, 'datos'));
  assert.equal(result.status, 'rolled-back');
  assert.equal(result.status === 'rolled-back' && result.keptDir, kept);
  put(base, { 'datos.restaurando/a.txt': 'otra', 'datos.restaurando/listo': PREVIOUS });
  assert.equal(applyPendingRestore(join(base, 'datos')).status, 'restored');
  assert.equal(readFileSync(join(kept, 'a.txt'), 'utf8'), 'antes');
});

test('una carpeta del usuario que empieza igual que los datos anteriores no se borra', (t) => {
  const base = pending(t);
  put(base, { 'datos.anterior-mio/x.txt': 'del usuario' });
  applyPendingRestore(join(base, 'datos'));
  assert.ok(existsSync(join(base, 'datos.anterior-mio', 'x.txt')));
});

test('al reanudar tras un corte, un fallo devuelve también lo que movió el arranque anterior', (t) => {
  const base = tempDir(t);
  put(base, {
    'datos/a.txt': 'nuevo',
    'datos/listo': PREVIOUS,
    'datos/Sisifo/Partitions/p': 'sesión',
    [`${PREVIOUS}/a.txt`]: 'antes',
    [`${PREVIOUS}/Sisifo/Local State`]: 'llave',
  });
  const result = applyPendingRestore(join(base, 'datos'), {
    rename: (from, to) => {
      if (from.endsWith('Local State')) throw new Error('EPERM');
      renameSync(from, to);
    },
  });
  assert.equal(result.status, 'rolled-back');
  assert.equal(assertConsistent(base), 'antes');
});

test('solo un proceso aplica la restauración; un apunte de uno muerto no estorba', (t) => {
  const data = join(tempDir(t), 'datos');
  const guard = `${data}.restaurando.pid`;
  assert.equal(applyAlone(data, () => applyAlone(data, () => 'dentro')), null);
  writeFileSync(guard, '');
  assert.equal(applyAlone(data, () => 'a la vez'), null);
  writeFileSync(guard, 'no es un número');
  assert.equal(applyAlone(data, () => 'hecho'), 'hecho');
  assert.equal(existsSync(guard), false);
});
