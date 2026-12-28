import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Secrets } from '../src/host/secrets.ts';
import { fakeCrypto, tempDataDir, unavailableCrypto } from './support.ts';

describe('Secrets', () => {
  it('guarda cifrado y recupera el secreto', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'secrets.json');
    const secrets = await Secrets.open(file, fakeCrypto);
    await secrets.set('a1', 'contraseña-secreta');
    assert.equal(secrets.get('a1'), 'contraseña-secreta');

    const raw = await readFile(file, 'utf8');
    assert.equal(raw.includes('contraseña-secreta'), false);
    const reloaded = await Secrets.open(file, fakeCrypto);
    assert.equal(reloaded.get('a1'), 'contraseña-secreta');
  });

  it('sin cifrado guarda en memoria (no en disco) para esta sesión', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'secrets.json');
    const secrets = await Secrets.open(file, unavailableCrypto);
    await secrets.set('a1', 'lo-que-sea');
    assert.equal(secrets.get('a1'), 'lo-que-sea');
    assert.equal(secrets.available(), false);
    await assert.rejects(readFile(file, 'utf8'));
    await secrets.remove('a1');
    assert.equal(secrets.get('a1'), null);
  });

  it('un secreto que no se puede descifrar se trata como ausente', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'secrets.json');
    const secrets = await Secrets.open(file, fakeCrypto);
    await secrets.set('a1', 'x');
    const broken = await Secrets.open(file, {
      ...fakeCrypto,
      available: () => true,
      encrypt: (text: string) => text,
      decrypt: () => {
        throw new Error('no se puede');
      },
    });
    assert.equal(broken.get('a1'), null);
  });

  it('no deja ficheros con el secreto en claro', async (t) => {
    const dir = await tempDataDir(t);
    const secrets = await Secrets.open(join(dir, 'secrets.json'), fakeCrypto);
    await secrets.set('a1', 'secreto123');
    for (const name of await readdir(dir)) {
      const content = await readFile(join(dir, name), 'utf8');
      assert.equal(content.includes('secreto123'), false, `«${name}» contiene el secreto en claro`);
    }
  });
});
