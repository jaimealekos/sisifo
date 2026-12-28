import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadJson, renameWithRetry, writeAtomic } from '../../src/store/atomic.ts';

const tempDir = (): Promise<string> => mkdtemp(join(tmpdir(), 'memento-atomic-'));

const errno = (code: string): NodeJS.ErrnoException => {
  const error = new Error(code) as NodeJS.ErrnoException;
  error.code = code;
  return error;
};

describe('atomic', () => {
  it('writeAtomic crea los directorios que faltan y loadJson devuelve el JSON', async () => {
    const dir = await tempDir();
    try {
      const file = join(dir, 'sub', 'data.json');
      await writeAtomic(file, JSON.stringify({ hola: 1 }));

      assert.deepEqual(await loadJson(file), { status: 'ok', value: { hola: 1 } });
      const names = await readdir(join(dir, 'sub'));
      assert.deepEqual(names, ['data.json']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('loadJson devuelve absent si el fichero no existe', async () => {
    const dir = await tempDir();
    try {
      assert.deepEqual(await loadJson(join(dir, 'nada.json')), { status: 'absent' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('loadJson aparta un JSON inválido como .corrupt-<timestamp> y no lanza', async () => {
    const dir = await tempDir();
    try {
      const file = join(dir, 'roto.json');
      await writeFile(file, 'no soy json', 'utf8');

      assert.deepEqual(await loadJson(file), { status: 'corrupt' });
      const names = await readdir(dir);
      assert.ok(names.some((name) => name.startsWith('roto.json.corrupt-')));
      assert.ok(!names.includes('roto.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('un fallo de escritura se propaga con el mensaje del contrato', async () => {
    const dir = await tempDir();
    try {
      const target = join(dir, 'ocupado');
      await mkdir(target, { recursive: true }); // un directorio en el destino hace fallar el rename

      await assert.rejects(
        writeAtomic(target, 'datos'),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /^No se pudo guardar /);
          assert.ok(error.message.includes(target));
          assert.ok(error.message.includes('Comprueba el espacio libre y los permisos de esa carpeta.'));
          return true;
        },
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('dos writeAtomic concurrentes al mismo fichero no se entrelazan', async () => {
    const dir = await tempDir();
    try {
      const file = join(dir, 'grande.bin');
      const uno = 'A'.repeat(500_000);
      const dos = 'B'.repeat(500_000);

      await Promise.all([writeAtomic(file, uno), writeAtomic(file, dos)]);

      const content = await readFile(file, 'utf8');
      assert.ok(content === uno || content === dos, 'el fichero debe contener exactamente una de las dos escrituras');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('renameWithRetry reintenta ante EPERM/EBUSY y termina bien', async () => {
    let calls = 0;
    const flaky = async (): Promise<void> => {
      calls += 1;
      if (calls < 3) throw errno(calls === 1 ? 'EPERM' : 'EBUSY');
    };

    await renameWithRetry(flaky, 'origen', 'destino');
    assert.equal(calls, 3);
  });

  it('renameWithRetry se rinde tras 5 intentos y propaga el error de bloqueo', async () => {
    let calls = 0;
    const alwaysBusy = async (): Promise<void> => {
      calls += 1;
      throw errno('EBUSY');
    };

    await assert.rejects(renameWithRetry(alwaysBusy, 'origen', 'destino'), /EBUSY/);
    assert.equal(calls, 5);
  });

  it('renameWithRetry no reintenta errores que no son de bloqueo', async () => {
    let calls = 0;
    const notFound = async (): Promise<void> => {
      calls += 1;
      throw errno('ENOENT');
    };

    await assert.rejects(renameWithRetry(notFound, 'origen', 'destino'), /ENOENT/);
    assert.equal(calls, 1);
  });
});
