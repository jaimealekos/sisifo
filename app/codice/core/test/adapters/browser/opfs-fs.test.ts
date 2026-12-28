import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OpfsVaultFs,
  requestPersistentStorage,
} from '../../../src/adapters/browser/opfs-fs.ts';
import { FileNotFoundError } from '../../../src/errors.ts';
import { createMemoryRoot, encode } from '../../support/memory-opfs.ts';

/** Sustituye `globalThis.navigator` durante `run` y lo restaura después. */
async function withNavigator<T>(value: unknown, run: () => Promise<T>): Promise<T> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true });
  try {
    return await run();
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'navigator');
    else Object.defineProperty(globalThis, 'navigator', previous);
  }
}

describe('OpfsVaultFs', () => {
  it('write crea carpetas, read devuelve los mismos bytes y no queda temporal', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    const data = encode('hola mundo');

    const written = await fs.write('a/b/c.md', data);
    assert.equal(written.size, data.length);
    assert.equal(Number.isInteger(written.mtime), true);
    assert.deepEqual(await fs.read('a/b/c.md'), data);
    assert.deepEqual([...await fs.list().then((m) => m.keys())], ['a/b/c.md']);
    assert.deepEqual([...root.children.keys()], ['a']);
  });

  it('list devuelve ficheros recursivos con /, sin carpetas', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    await fs.write('a/b/c.md', encode('x'));
    await fs.write('d.md', encode('yy'));

    const list = await fs.list();
    assert.deepEqual([...list.keys()].sort(), ['a/b/c.md', 'd.md']);
    const stat = list.get('a/b/c.md');
    assert.ok(stat);
    assert.equal(stat.size, 1);
    assert.equal(Number.isInteger(stat.mtime), true);
  });

  it('stat de inexistente es null y read lanza FileNotFoundError', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    assert.equal(await fs.stat('nope.md'), null);
    await assert.rejects(() => fs.read('nope.md'), FileNotFoundError);
  });

  it('un fallo al escribir el temporal no toca el fichero definitivo y no deja temporal', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    await fs.write('c.md', encode('viejo'));

    root.failWrites.add('c.md.codice-tmp');
    await assert.rejects(() => fs.write('c.md', encode('nuevo')), /fallo simulado/);

    assert.deepEqual(await fs.read('c.md'), encode('viejo'));
    assert.deepEqual([...root.children.keys()], ['c.md']);
  });

  it('un fallo al escribir el destino no toca el fichero definitivo y no deja temporal', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    await fs.write('c.md', encode('viejo'));

    root.failWrites.add('c.md');
    await assert.rejects(() => fs.write('c.md', encode('nuevo')), /fallo simulado/);

    assert.deepEqual(await fs.read('c.md'), encode('viejo'));
    assert.deepEqual([...root.children.keys()], ['c.md']);
  });

  it('move crea el destino y borra la carpeta de origen que queda vacía', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    await fs.write('a/x.md', encode('hola'));

    await fs.move('a/x.md', 'b/y.md');
    assert.deepEqual(await fs.read('b/y.md'), encode('hola'));
    assert.deepEqual([...root.children.keys()], ['b']);
  });

  it('move solo de mayúsculas deja el nombre nuevo', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    await fs.write('Nota.md', encode('x'));

    await fs.move('Nota.md', 'nota.md');
    assert.deepEqual([...root.children.keys()], ['nota.md']);
  });

  it('move a la misma ruta devuelve el stat sin borrar el fichero', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    await fs.write('x.md', encode('hola'));

    const moved = await fs.move('x.md', 'x.md');
    assert.equal(moved.size, 4);
    assert.deepEqual(await fs.read('x.md'), encode('hola'));
  });

  it('move de un origen inexistente lanza FileNotFoundError', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    await assert.rejects(() => fs.move('nope.md', 'otro.md'), FileNotFoundError);
    await assert.rejects(() => fs.move('nope.md', 'nope.md'), FileNotFoundError);
  });

  it('stat/read/trash sobre una carpeta o a través de un fichero dan error en castellano', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    await fs.write('a/x.md', encode('x'));
    await fs.write('f.md', encode('y'));
    const expected = /Revisa que la ruta sea un fichero/;

    await assert.rejects(() => fs.stat('a'), expected);
    await assert.rejects(() => fs.read('a'), expected);
    await assert.rejects(() => fs.trash('a'), expected);
    await assert.rejects(() => fs.stat('f.md/x.md'), expected);
    await assert.rejects(() => fs.read('f.md/x.md'), expected);
  });

  it('trash deja el fichero en .trash, borra las carpetas vacías y reemplaza al repetir', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);

    await fs.write('a/x.md', encode('uno'));
    await fs.trash('a/x.md');
    assert.equal(await fs.stat('a/x.md'), null);
    assert.equal(root.children.has('a'), false);
    assert.deepEqual(await fs.read('.trash/a/x.md'), encode('uno'));

    await fs.write('a/x.md', encode('dos'));
    await fs.trash('a/x.md');
    assert.deepEqual(await fs.read('.trash/a/x.md'), encode('dos'));
    assert.deepEqual([...root.children.keys()], ['.trash']);
  });

  it('trash reemplaza una carpeta que ocupa el destino en .trash', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    await fs.write('b/c.md', encode('dentro'));
    await fs.trash('b/c.md');
    await fs.write('b', encode('fichero'));

    await fs.trash('b');

    assert.deepEqual(await fs.read('.trash/b'), encode('fichero'));
    assert.deepEqual([...await fs.list().then((m) => m.keys())], ['.trash/b']);
    assert.deepEqual([...root.children.keys()], ['.trash']);
  });

  it('trash de un fichero inexistente no hace nada', async () => {
    const fs = new OpfsVaultFs(createMemoryRoot());
    await fs.trash('nope.md');
  });

  it('isAvailable es false si entries() lanza', async () => {
    const root = createMemoryRoot();
    const fs = new OpfsVaultFs(root);
    assert.equal(await fs.isAvailable(), true);
    root.entriesError = new Error('OPFS no disponible');
    assert.equal(await fs.isAvailable(), false);
  });

  it('requestPersistentStorage devuelve false si navigator.storage no existe', async () => {
    assert.equal(await requestPersistentStorage(), false);
  });

  it('requestPersistentStorage devuelve true si se concede y false si persist falla', async () => {
    await withNavigator({ storage: { persist: async () => true } }, async () => {
      assert.equal(await requestPersistentStorage(), true);
    });
    await withNavigator(
      { storage: { persist: async () => { throw new Error('denegado'); } } },
      async () => {
        assert.equal(await requestPersistentStorage(), false);
      },
    );
  });

  it('open crea codice/vaults/<vaultName> y permite escribir', async () => {
    const root = createMemoryRoot();
    await withNavigator({ storage: { getDirectory: async () => root } }, async () => {
      const fs = await OpfsVaultFs.open('mi-vault');
      await fs.write('nota.md', encode('hola'));
      assert.deepEqual(await fs.read('nota.md'), encode('hola'));
    });
    assert.equal(root.children.has('codice'), true);
  });

  it('open lanza error en castellano si no hay navigator.storage', async () => {
    await withNavigator({}, async () => {
      await assert.rejects(() => OpfsVaultFs.open('mi-vault'), /no ofrece OPFS/);
    });
  });
});

describe('MemoryDirHandle (doble de OPFS)', () => {
  it('acumula chunks y close sustituye siempre el contenido (sin write deja 0 bytes)', async () => {
    const root = createMemoryRoot();
    const handle = await root.getFileHandle('x.md', { create: true });

    const first = await handle.createWritable();
    await first.write(encode('ab'));
    await first.write(encode('cd'));
    await first.close();
    assert.deepEqual(
      new Uint8Array(await (await handle.getFile()).arrayBuffer()),
      encode('abcd'),
    );

    const second = await handle.createWritable();
    await second.close();
    assert.equal((await handle.getFile()).size, 0);
  });

  it('arrayBuffer devuelve una copia por llamada', async () => {
    const root = createMemoryRoot();
    const handle = await root.getFileHandle('x.md', { create: true });
    const writable = await handle.createWritable();
    await writable.write(encode('abc'));
    await writable.close();

    const file = await handle.getFile();
    const first = new Uint8Array(await file.arrayBuffer());
    first[0] = 0;
    const second = new Uint8Array(await file.arrayBuffer());
    assert.equal(new TextDecoder().decode(second), 'abc');
  });
});
