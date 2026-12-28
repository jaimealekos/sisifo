import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { NodeVaultFs, retryRename } from '../../../src/adapters/node/vault-fs.ts';
import { FileNotFoundError, InvalidPathError } from '../../../src/errors.ts';

const encoder = new TextEncoder();

async function makeRoot(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'codice-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

describe('NodeVaultFs', () => {
  it('write crea carpetas, read devuelve los mismos bytes y no queda temporal', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    const data = encoder.encode('hola mundo');

    const written = await fs.write('a/b/c.md', data);
    assert.equal(written.size, data.length);
    assert.equal(Number.isInteger(written.mtime), true);
    assert.deepEqual(await fs.read('a/b/c.md'), data);
    assert.deepEqual(await readdir(join(root, 'a', 'b')), ['c.md']);
    assert.deepEqual(await readdir(root), ['a']);
  });

  it('list devuelve ficheros recursivos con /, sin carpetas', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    await fs.write('a/b/c.md', encoder.encode('x'));
    await fs.write('d.md', encoder.encode('yy'));

    const list = await fs.list();
    assert.deepEqual([...list.keys()].sort(), ['a/b/c.md', 'd.md']);
    const stat = list.get('a/b/c.md');
    assert.ok(stat);
    assert.equal(stat.size, 1);
    assert.equal(Number.isInteger(stat.mtime), true);
  });

  it('list ignora los enlaces simbólicos', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    await fs.write('real.md', encoder.encode('x'));
    try {
      await symlink(join(root, 'real.md'), join(root, 'link.md'));
    } catch {
      t.skip('el sistema no permite crear enlaces simbólicos');
      return;
    }
    assert.deepEqual([...await fs.list().then((m) => m.keys())], ['real.md']);
  });

  it('stat de inexistente es null y read lanza FileNotFoundError', async (t) => {
    const fs = new NodeVaultFs(await makeRoot(t));
    assert.equal(await fs.stat('nope.md'), null);
    await assert.rejects(() => fs.read('nope.md'), FileNotFoundError);
  });

  it('move crea el destino y borra la carpeta de origen que queda vacía', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    await fs.write('a/x.md', encoder.encode('hola'));

    await fs.move('a/x.md', 'b/y.md');
    assert.deepEqual(await fs.read('b/y.md'), encoder.encode('hola'));
    assert.deepEqual(await readdir(root), ['b']);
    assert.deepEqual(await readdir(join(root, 'b')), ['y.md']);
  });

  it('move solo de mayúsculas deja el nombre en minúsculas', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    await fs.write('Nota.md', encoder.encode('x'));

    await fs.move('Nota.md', 'nota.md');
    assert.deepEqual(await readdir(root), ['nota.md']);
  });

  it('move de un origen inexistente lanza FileNotFoundError', async (t) => {
    const fs = new NodeVaultFs(await makeRoot(t));
    await assert.rejects(() => fs.move('nope.md', 'otro.md'), FileNotFoundError);
  });

  it('trash deja el fichero en .trash y reemplaza al repetir', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);

    await fs.write('a/x.md', encoder.encode('uno'));
    await fs.trash('a/x.md');
    assert.equal(await fs.stat('a/x.md'), null);
    assert.deepEqual(await fs.read('.trash/a/x.md'), encoder.encode('uno'));

    await fs.write('a/x.md', encoder.encode('dos'));
    await fs.trash('a/x.md');
    assert.deepEqual(await fs.read('.trash/a/x.md'), encoder.encode('dos'));
    assert.deepEqual(await readdir(root), ['.trash']);
  });

  it('trash de un fichero inexistente no hace nada', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);
    await fs.trash('nope.md');
    assert.deepEqual(await readdir(root), []);
  });

  it('rechaza rutas que salen de la raíz', async (t) => {
    const fs = new NodeVaultFs(await makeRoot(t));
    await assert.rejects(() => fs.write('../fuera.md', encoder.encode('x')), InvalidPathError);
    await assert.rejects(() => fs.read('../fuera.md'), InvalidPathError);
  });

  it('isAvailable es false con una raíz inexistente', async (t) => {
    const root = await makeRoot(t);
    assert.equal(await new NodeVaultFs(join(root, 'no-existe')).isAvailable(), false);
    assert.equal(await new NodeVaultFs(root).isAvailable(), true);
  });

  const nfdName = 'Cancio\u0301n.md';
  const nfcName = nfdName.normalize('NFC');

  it('list devuelve en NFC un fichero guardado en NFD', async (t) => {
    const root = await makeRoot(t);
    assert.notEqual(nfdName, nfcName);
    await writeFile(join(root, nfdName), 'hola');
    const fs = new NodeVaultFs(root);

    assert.deepEqual([...await fs.list().then((m) => m.keys())], [nfcName]);
  });

  it('read y stat con la ruta NFC leen el fichero NFD real, sin gemelo', async (t) => {
    const root = await makeRoot(t);
    await writeFile(join(root, nfdName), 'hola');
    const fs = new NodeVaultFs(root);

    const stat = await fs.stat(nfcName);
    assert.ok(stat);
    assert.equal(stat.size, 4);
    assert.deepEqual(await fs.read(nfcName), encoder.encode('hola'));
    assert.deepEqual(await readdir(root), [nfdName]);
  });

  it('write con la ruta NFC sobrescribe el fichero NFD sin crear un gemelo', async (t) => {
    const root = await makeRoot(t);
    await writeFile(join(root, nfdName), 'viejo');
    const fs = new NodeVaultFs(root);

    const written = await fs.write(nfcName, encoder.encode('nuevo'));
    assert.equal(written.size, 5);
    assert.deepEqual(await fs.read(nfcName), encoder.encode('nuevo'));
    assert.deepEqual(await readdir(root), [nfdName]);
  });

  it('move con la ruta NFC mueve el fichero NFD real', async (t) => {
    const root = await makeRoot(t);
    await writeFile(join(root, nfdName), 'hola');
    const fs = new NodeVaultFs(root);

    await fs.move(nfcName, 'otra.md');
    assert.deepEqual(await readdir(root), ['otra.md']);
    assert.deepEqual(await fs.read('otra.md'), encoder.encode('hola'));
  });

  it('trash con la ruta NFC mueve el fichero NFD real a .trash', async (t) => {
    const root = await makeRoot(t);
    await writeFile(join(root, nfdName), 'hola');
    const fs = new NodeVaultFs(root);

    await fs.trash(nfcName);
    assert.equal(await fs.stat(nfcName), null);
    assert.deepEqual(await readdir(root), ['.trash']);
    assert.deepEqual(await fs.read('.trash/' + nfcName), encoder.encode('hola'));
  });

  it('un fichero nuevo se crea en NFC', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);

    await fs.write(nfcName, encoder.encode('x'));
    assert.deepEqual(await readdir(root), [nfcName]);
  });

  const oldTime = new Date(2020, 0, 1);
  const newTime = new Date(2021, 0, 1);
  const collisionReason = 'hay otro fichero con el mismo nombre escrito de otra forma';

  async function writeTwins(root: string, nfdTime: Date, nfcTime: Date): Promise<void> {
    await writeFile(join(root, nfdName), 'uno');
    await writeFile(join(root, nfcName), 'dos');
    await utimes(join(root, nfdName), nfdTime, nfdTime);
    await utimes(join(root, nfcName), nfcTime, nfcTime);
  }

  it('dos nombres con la misma forma NFC: gana el mtime más reciente y el otro es inválido', async (t) => {
    const root = await makeRoot(t);
    assert.notEqual(nfdName, nfcName);
    await writeTwins(root, newTime, oldTime); // la NFD es la más reciente
    const fs = new NodeVaultFs(root);
    assert.deepEqual((await readdir(root)).sort(), [nfdName, nfcName].sort());

    const list = await fs.list();
    assert.equal(list.size, 1);
    assert.deepEqual([...list.keys()], [nfcName]);
    // read/stat de la ruta NFC usan siempre el ganador (aquí, la NFD más reciente).
    assert.deepEqual(await fs.read(nfcName), encoder.encode('uno'));

    const invalid = await fs.invalidPaths();
    assert.equal(invalid.length, 1);
    assert.equal(invalid[0]?.path, nfcName);
    assert.equal(invalid[0]?.reason, collisionReason);
  });

  it('colisión NFC: la gemela NFC más reciente gana a la NFD', async (t) => {
    const root = await makeRoot(t);
    await writeTwins(root, oldTime, newTime); // la NFC es la más reciente
    const fs = new NodeVaultFs(root);

    await fs.list();
    assert.deepEqual(await fs.read(nfcName), encoder.encode('dos'));
    const invalid = await fs.invalidPaths();
    assert.equal(invalid.length, 1);
    assert.equal(invalid[0]?.path, nfdName);
    assert.equal(invalid[0]?.reason, collisionReason);
  });

  it('colisión NFC: con el mismo mtime gana la forma NFC', async (t) => {
    const root = await makeRoot(t);
    await writeTwins(root, oldTime, oldTime);
    const fs = new NodeVaultFs(root);

    await fs.list();
    assert.deepEqual(await fs.read(nfcName), encoder.encode('dos'));
    const invalid = await fs.invalidPaths();
    assert.equal(invalid.length, 1);
    assert.equal(invalid[0]?.path, nfdName);
  });

  it('no cachea un ENOENT: la carpeta puede aparecer después en NFD', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);

    assert.equal(await fs.stat('sub/' + nfcName), null);
    await mkdir(join(root, 'sub'), { recursive: true });
    await writeFile(join(root, 'sub', nfdName), 'hola');

    assert.deepEqual(await fs.read('sub/' + nfcName), encoder.encode('hola'));
  });

  it('write crea la carpeta nueva y no deja caché envenenada', async (t) => {
    const root = await makeRoot(t);
    const fs = new NodeVaultFs(root);

    await fs.write('nueva/' + nfcName, encoder.encode('x'));
    assert.deepEqual(await readdir(join(root, 'nueva')), [nfcName]);
    assert.deepEqual(await fs.read('nueva/' + nfcName), encoder.encode('x'));
  });
});

function eperm(): NodeJS.ErrnoException {
  return Object.assign(new Error('fichero abierto'), { code: 'EPERM' });
}

describe('retryRename', () => {
  it('reintenta EPERM/EBUSY y acaba resolviendo', async () => {
    let calls = 0;
    await retryRename(
      async () => {
        calls += 1;
        if (calls <= 2) throw eperm();
      },
      'tmp',
      'destino',
      'nota.md',
    );
    assert.equal(calls, 3);
  });

  it('tras agotar los reintentos lanza un mensaje que lo explica', async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        retryRename(
          async () => {
            calls += 1;
            throw eperm();
          },
          'tmp',
          'destino',
          'nota.md',
        ),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /nota\.md/);
        assert.match(error.message, /otro programa tiene el fichero abierto/);
        return true;
      },
    );
    assert.equal(calls, 11);
  });

  it('no reintenta un error que no sea EPERM/EBUSY', async () => {
    let calls = 0;
    await assert.rejects(() =>
      retryRename(
        async () => {
          calls += 1;
          throw Object.assign(new Error('otro'), { code: 'EACCES' });
        },
        'tmp',
        'destino',
        'nota.md',
      ),
    );
    assert.equal(calls, 1);
  });
});
