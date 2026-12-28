import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../../src/sync/scanner.ts';
import { sha256Hex } from '../../src/hash.ts';
import { FileNotFoundError } from '../../src/errors.ts';
import { MemoryVaultFs } from '../support/memory-fs.ts';
import type { IndexEntry } from '../../src/types.ts';

const encoder = new TextEncoder();
const bytes = (text: string): Uint8Array => encoder.encode(text);
const stableClock = (): number => 1000;

function entry(path: string, over: Partial<IndexEntry> = {}): IndexEntry {
  return { id: `id:${path}`, path, version: 1, hash: '', size: 0, mtime: 0, ...over };
}

describe('scan', () => {
  it('vault e índice coinciden: sin cambios y sin leer ningún fichero', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    const stat = await fs.stat('a.md');
    assert.ok(stat);
    const e = entry('a.md', { hash: await sha256Hex(bytes('hola')), size: stat.size, mtime: stat.mtime });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.touched, []);
    assert.deepEqual(result.invalid, []);
    assert.equal(fs.readCount, 0);
  });

  it('mtime cambia pero el contenido no: touched con el mtime nuevo', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    const e = entry('a.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 999 });
    const result = await scan(fs, [e]);
    assert.equal(result.changes.length, 0);
    assert.equal(result.touched.length, 1);
    const t = result.touched[0];
    assert.ok(t);
    assert.equal(t.path, 'a.md');
    assert.equal(t.hash, e.hash);
    assert.equal(t.size, 4);
    assert.equal(t.mtime, 1000);
  });

  it('contenido cambia: modified con el hash nuevo', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    const e = entry('a.md', { hash: await sha256Hex(bytes('adios')), size: 5, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.equal(result.changes.length, 1);
    const c = result.changes[0];
    assert.ok(c);
    assert.equal(c.kind, 'modified');
    if (c.kind === 'modified') {
      assert.equal(c.hash, await sha256Hex(bytes('hola')));
      assert.equal(c.size, 4);
      assert.equal(c.mtime, 1000);
    }
  });

  it('fichero nuevo: created', async () => {
    const fs = new MemoryVaultFs({ 'nueva.md': 'x' }, stableClock);
    const result = await scan(fs, []);
    assert.deepEqual(result.changes, [{ kind: 'created', path: 'nueva.md', size: 1, mtime: 1000 }]);
  });

  it('fichero borrado: deleted', async () => {
    const fs = new MemoryVaultFs({}, stableClock);
    const e = entry('a.md', { hash: 'h', size: 1, mtime: 5 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'deleted', entry: e }]);
  });

  it('renombrado sin cambio de contenido: un solo moved', async () => {
    const fs = new MemoryVaultFs({ 'nueva/nota.md': 'hola' }, stableClock);
    const e = entry('vieja/nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [
      { kind: 'moved', entry: e, path: 'nueva/nota.md', size: 4, mtime: 1000 },
    ]);
  });

  it('renombrado con cambio de contenido: deleted + created', async () => {
    const fs = new MemoryVaultFs({ 'b.md': 'otro' }, stableClock);
    const e = entry('a.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [
      { kind: 'created', path: 'b.md', size: 4, mtime: 1000 },
      { kind: 'deleted', entry: e },
    ]);
  });

  it('cambio solo de mayúsculas: moved', async () => {
    const fs = new MemoryVaultFs({ 'nota.md': 'hola' }, stableClock);
    const e = entry('Nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 999 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'moved', entry: e, path: 'nota.md', size: 4, mtime: 1000 }]);
  });

  it('cambio de mayúsculas con contenido nuevo: moved', async () => {
    const fs = new MemoryVaultFs({ 'nota.md': 'otro' }, stableClock);
    const e = entry('Nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 999 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'moved', entry: e, path: 'nota.md', size: 4, mtime: 1000 }]);
  });

  it('entrada version 0 con fichero presente: modified', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    const e = entry('a.md', { version: 0, hash: '', size: 0, mtime: 0 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [
      { kind: 'modified', entry: e, hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 },
    ]);
  });

  it('entrada version 0 sin fichero: deleted', async () => {
    const fs = new MemoryVaultFs({}, stableClock);
    const e = entry('a.md', { version: 0, hash: '', size: 0, mtime: 0 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'deleted', entry: e }]);
  });

  it('una entrada con ruta ahora inválida no se marca como deleted', async () => {
    const fs = new MemoryVaultFs({ 'a:b.md': 'x' }, stableClock);
    const e = entry('a:b.md', { hash: 'h', size: 1, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.invalid.map((item) => item.path), ['a:b.md']);
  });

  it('una entrada con ruta ahora excluida no se marca como deleted', async () => {
    const fs = new MemoryVaultFs({ '.trash/nota.md': 'hola' }, stableClock);
    const e = entry('.trash/nota.md', { hash: 'h', size: 4, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.invalid, []);
  });

  it('la nueva con el mismo nombre gana a la que solo comparte contenido', async () => {
    const fs = new MemoryVaultFs({ 'copia/nota.md': 'hola', 'copia/otro.md': 'hola' }, stableClock);
    const e = entry('docs/nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 0 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [
      { kind: 'moved', entry: e, path: 'copia/nota.md', size: 4, mtime: 1000 },
      { kind: 'created', path: 'copia/otro.md', size: 4, mtime: 1000 },
    ]);
  });

  it('entre nuevas iguales empareja la de ruta por unidades de código menor', async () => {
    const fs = new MemoryVaultFs({ 'b/nota.md': 'hola', 'a/nota.md': 'hola' }, stableClock);
    const e = entry('docs/nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 0 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [
      { kind: 'moved', entry: e, path: 'a/nota.md', size: 4, mtime: 1000 },
      { kind: 'created', path: 'b/nota.md', size: 4, mtime: 1000 },
    ]);
  });

  it('asigna antes el par de mismo nombre aunque la desaparecida sea posterior', async () => {
    const fs = new MemoryVaultFs({ 'c/y.md': 'Y' }, stableClock);
    const hashY = await sha256Hex(bytes('Y'));
    const a = entry('a/x.md', { hash: hashY, size: 1, mtime: 0 });
    const b = entry('b/y.md', { hash: hashY, size: 1, mtime: 0 });
    const result = await scan(fs, [a, b]);
    assert.deepEqual(result.changes, [
      { kind: 'moved', entry: b, path: 'c/y.md', size: 1, mtime: 1000 },
      { kind: 'deleted', entry: a },
    ]);
  });

  it('ejemplo del revisor: puntúa todos los pares y respeta el mismo nombre', async () => {
    const fs = new MemoryVaultFs({ 'c/y.md': 'Y', 'd/z.md': 'X' }, stableClock);
    const hashX = await sha256Hex(bytes('X'));
    const hashY = await sha256Hex(bytes('Y'));
    const a = entry('a/x.md', { hash: hashX, size: 1, mtime: 0 });
    const b = entry('b/y.md', { hash: hashY, size: 1, mtime: 0 });
    const result = await scan(fs, [a, b]);
    assert.deepEqual(result.changes, [
      { kind: 'moved', entry: b, path: 'c/y.md', size: 1, mtime: 1000 },
      { kind: 'moved', entry: a, path: 'd/z.md', size: 1, mtime: 1000 },
    ]);
  });

  it('dos rutas que solo difieren en mayúsculas: la que no corresponde es invalid', async () => {
    const fs = new MemoryVaultFs({ 'Dup.md': 'a', 'dup.md': 'b' }, stableClock);
    const stat = await fs.stat('Dup.md');
    assert.ok(stat);
    const e = entry('Dup.md', { hash: await sha256Hex(bytes('a')), size: stat.size, mtime: stat.mtime });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, []);
    assert.deepEqual(result.invalid, [{ path: 'dup.md', reason: 'coincide con otra ruta salvo mayúsculas' }]);
  });

  it('sin entrada, la primera en orden de código se conserva y la otra es invalid', async () => {
    const fs = new MemoryVaultFs({ 'Dup.md': 'a', 'dup.md': 'b' }, stableClock);
    const result = await scan(fs, []);
    assert.deepEqual(result.changes, [{ kind: 'created', path: 'Dup.md', size: 1, mtime: 1000 }]);
    assert.deepEqual(result.invalid, [{ path: 'dup.md', reason: 'coincide con otra ruta salvo mayúsculas' }]);
  });

  it('ignora las rutas excluidas y sincroniza .codice/icons.json', async () => {
    const fs = new MemoryVaultFs(
      {
        '.trash/x.md': 'x',
        '.codice/workspace-a.json': '{}',
        'temp.md.codice-tmp': 'x',
        '.codice/icons.json': '{}',
        'nota.md': 'hola',
      },
      stableClock,
    );
    const e = entry('nota.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'created', path: '.codice/icons.json', size: 2, mtime: 1000 }]);
  });

  it('ruta no válida: va a invalid y nunca a changes', async () => {
    const fs = new MemoryVaultFs({ 'a:b.md': 'x' }, stableClock);
    const result = await scan(fs, []);
    assert.deepEqual(result.changes, []);
    assert.equal(result.invalid.length, 1);
    const item = result.invalid[0];
    assert.ok(item);
    assert.equal(item.path, 'a:b.md');
    assert.match(item.reason, /:/);
  });

  it('ordena changes por moved, modified, created y deleted', async () => {
    const fs = new MemoryVaultFs({ 'm.md': 'nuevo', 'nuevo/b.md': 'hola', 'a.md': 'ab' }, stableClock);
    const entries = [
      entry('vieja/b.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 }),
      entry('z.md', { hash: 'x', size: 3, mtime: 1000 }),
      entry('m.md', { hash: 'viejo', size: 5, mtime: 999 }),
    ];
    const result = await scan(fs, entries);
    assert.deepEqual(result.changes.map((c) => c.kind), ['moved', 'modified', 'created', 'deleted']);
  });

  it('ordena touched e invalid por ruta', async () => {
    const fs = new MemoryVaultFs(
      { 'b.md': 'hola', 'a.md': 'hola', 'b:b.md': 'x', 'a:a.md': 'x' },
      stableClock,
    );
    const h = await sha256Hex(bytes('hola'));
    const result = await scan(fs, [
      entry('b.md', { hash: h, size: 4, mtime: 999 }),
      entry('a.md', { hash: h, size: 4, mtime: 999 }),
    ]);
    assert.deepEqual(result.touched.map((t) => t.path), ['a.md', 'b.md']);
    assert.deepEqual(result.invalid.map((i) => i.path), ['a:a.md', 'b:b.md']);
  });

  it('usa la función hash inyectada', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    let calls = 0;
    const result = await scan(fs, [entry('a.md', { hash: 'constante', size: 4, mtime: 999 })], {
      hash: async () => {
        calls += 1;
        return 'constante';
      },
    });
    assert.equal(calls, 1);
    assert.deepEqual(result.touched.map((t) => t.path), ['a.md']);
  });

  it('propaga errores de lectura distintos de FileNotFoundError', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    fs.read = async (): Promise<Uint8Array> => {
      throw new Error('disco roto');
    };
    await assert.rejects(scan(fs, [entry('a.md', { hash: 'otro', size: 4, mtime: 999 })]), /disco roto/);
  });

  it('un fichero que desaparece entre list y read cuenta como desaparecido', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    fs.read = async (): Promise<Uint8Array> => {
      throw new FileNotFoundError('a.md');
    };
    const e = entry('a.md', { hash: await sha256Hex(bytes('adios')), size: 4, mtime: 999 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'deleted', entry: e }]);
  });

  it('una nueva que desaparece entre list y read no se crea', async () => {
    const fs = new MemoryVaultFs({ 'nueva.md': 'hola' }, stableClock);
    fs.read = async (): Promise<Uint8Array> => {
      throw new FileNotFoundError('nueva.md');
    };
    const e = entry('z.md', { hash: await sha256Hex(bytes('hola')), size: 4, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.deepEqual(result.changes, [{ kind: 'deleted', entry: e }]);
  });

  it('no lee una nueva cuyo tamaño no coincide con ninguna desaparecida', async () => {
    const fs = new MemoryVaultFs({ 'nueva.md': 'abc' }, stableClock);
    const e = entry('z.md', { hash: 'h', size: 9, mtime: 1000 });
    const result = await scan(fs, [e]);
    assert.equal(fs.readCount, 0);
    assert.deepEqual(result.changes, [
      { kind: 'created', path: 'nueva.md', size: 3, mtime: 1000 },
      { kind: 'deleted', entry: e },
    ]);
  });
});

describe('MemoryVaultFs', () => {
  it('empieza disponible y list()/stat() reflejan los ficheros', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    assert.equal(await fs.isAvailable(), true);
    fs.available = false;
    assert.equal(await fs.isAvailable(), false);
    fs.available = true;

    const listed = await fs.list();
    assert.deepEqual(listed.get('a.md'), { size: 4, mtime: 1000 });
    assert.deepEqual(await fs.stat('a.md'), { size: 4, mtime: 1000 });
    assert.equal(await fs.stat('no-existe.md'), null);
  });

  it('write crea el fichero con el mtime del reloj', async () => {
    const fs = new MemoryVaultFs({}, stableClock);
    const stat = await fs.write('carpeta/a.md', bytes('abc'));
    assert.deepEqual(stat, { size: 3, mtime: 1000 });
    assert.deepEqual(await fs.stat('carpeta/a.md'), { size: 3, mtime: 1000 });
  });

  it('copia los bytes en constructor, write y read', async () => {
    const input = bytes('abc');
    const fs = new MemoryVaultFs({ 'a.md': input }, stableClock);
    input[0] = 0;
    const firstRead = await fs.read('a.md');
    firstRead[0] = 0;
    assert.deepEqual(await fs.read('a.md'), bytes('abc'));

    const written = bytes('xyz');
    await fs.write('b.md', written);
    written[0] = 0;
    assert.deepEqual(await fs.read('b.md'), bytes('xyz'));
  });

  it('read lanza FileNotFoundError si falta el fichero', async () => {
    const fs = new MemoryVaultFs({}, stableClock);
    await assert.rejects(fs.read('a.md'), FileNotFoundError);
  });

  it('move mueve y lanza FileNotFoundError si falta el origen', async () => {
    const fs = new MemoryVaultFs({ 'a.md': 'hola' }, stableClock);
    const stat = await fs.move('a.md', 'b.md');
    assert.deepEqual(stat, { size: 4, mtime: 1000 });
    assert.equal(await fs.stat('a.md'), null);
    assert.deepEqual(await fs.stat('b.md'), { size: 4, mtime: 1000 });
    await assert.rejects(fs.move('no-existe.md', 'otro.md'), FileNotFoundError);
  });

  it('move admite cambios solo de mayúsculas', async () => {
    const fs = new MemoryVaultFs({ 'Nota.md': 'hola' }, stableClock);
    await fs.move('Nota.md', 'nota.md');
    assert.equal(await fs.stat('Nota.md'), null);
    assert.deepEqual(await fs.stat('nota.md'), { size: 4, mtime: 1000 });
  });

  it('trash mueve a .trash/ y no hace nada si falta', async () => {
    const fs = new MemoryVaultFs({ 'carpeta/a.md': 'hola' }, stableClock);
    await fs.trash('carpeta/a.md');
    assert.equal(await fs.stat('carpeta/a.md'), null);
    assert.deepEqual(await fs.stat('.trash/carpeta/a.md'), { size: 4, mtime: 1000 });
    await fs.trash('no-existe.md');
  });
});
