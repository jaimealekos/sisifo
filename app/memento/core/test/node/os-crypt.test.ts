// Pruebas de `os-crypt`: formato compatible con safeStorage/OSCrypt sin DPAPI real (unprotect
// inyectado). Cada prueba usa su propia carpeta temporal y es independiente de las demás.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { createOsCrypt, parseEncryptedKey } from '../../src/node/os-crypt.ts';
import type { DpapiUnprotect } from '../../src/node/os-crypt.ts';

const KEY = Buffer.alloc(32, 0x2a);
const unprotect: DpapiUnprotect = async () => KEY;

async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'memento-oscrypt-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

/** Escribe un `Local State` con una clave os_crypt «DPAPI» + blob. */
async function writeLocalState(dir: string): Promise<void> {
  const encryptedKey = Buffer.concat([Buffer.from('DPAPI', 'ascii'), Buffer.from('blob-dpapi')]).toString('base64');
  await writeFile(join(dir, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: encryptedKey } }), 'utf8');
}

/** Genera un cifrado «v10» igual al de OSCrypt, para comprobar el formato que lee `decrypt`. */
function encryptV10(key: Buffer, text: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from('v10', 'ascii'), nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
}

test('ida y vuelta: cifra y descifra con la clave de Local State', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const crypto = await createOsCrypt(dir, unprotect);
  assert.ok(crypto);
  assert.equal(crypto.available(), true);

  const encoded = crypto.encrypt('contraseña-secreta');
  assert.equal(encoded.includes('contraseña-secreta'), false);
  assert.equal(crypto.decrypt(encoded), 'contraseña-secreta');
});

test('descifra un «v10» generado aparte con la misma clave', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const crypto = await createOsCrypt(dir, unprotect);
  assert.ok(crypto);
  assert.equal(crypto.decrypt(encryptV10(KEY, 'token-oauth')), 'token-oauth');
});

test('prefijo desconocido: error claro al descifrar', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const crypto = await createOsCrypt(dir, unprotect);
  assert.ok(crypto);
  const ajeno = Buffer.concat([Buffer.from('v20', 'ascii'), Buffer.alloc(40)]).toString('base64');
  assert.throws(() => crypto.decrypt(ajeno), /prefijo desconocido/);
});

test('Local State ausente: createOsCrypt devuelve null (fallback)', async (t) => {
  const dir = await tempDataDir(t);
  const sinDpapi: DpapiUnprotect = async () => {
    throw new Error('no debería descifrarse DPAPI');
  };
  assert.equal(await createOsCrypt(dir, sinDpapi), null);
});

test('Local State sin os_crypt: parseEncryptedKey devuelve null', () => {
  assert.equal(parseEncryptedKey(JSON.stringify({ foo: 1 })), null);
});

test('clave que no empieza por DPAPI: error explícito', () => {
  const encoded = Buffer.from('NO-DPAPI-clave', 'ascii').toString('base64');
  assert.throws(
    () => parseEncryptedKey(JSON.stringify({ os_crypt: { encrypted_key: encoded } })),
    /no empieza por «DPAPI»/,
  );
});

test('Local State con JSON inválido: error explícito', () => {
  assert.throws(() => parseEncryptedKey('{ no es json'), /JSON válido/);
});

test('clave os_crypt de longitud errónea: error explícito', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const corta: DpapiUnprotect = async () => Buffer.alloc(16);
  await assert.rejects(createOsCrypt(dir, corta), /mide 16 bytes/);
});

test('datos «v10» más cortos que el mínimo: error al descifrar', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const crypto = await createOsCrypt(dir, unprotect);
  assert.ok(crypto);
  const corto = Buffer.concat([Buffer.from('v10', 'ascii'), Buffer.alloc(10)]).toString('base64');
  assert.throws(() => crypto.decrypt(corto), /más cortos/);
});

test('tag manipulado: error de autenticación al descifrar', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const crypto = await createOsCrypt(dir, unprotect);
  assert.ok(crypto);
  const data = Buffer.from(encryptV10(KEY, 'token-oauth'), 'base64');
  const last = data.length - 1;
  data.writeUInt8(data.readUInt8(last) ^ 0x01, last);
  assert.throws(() => crypto.decrypt(data.toString('base64')));
});

test('si DPAPI falla, el mensaje indica cómo regenerar Local State con el nombre de la app', async (t) => {
  const dir = await tempDataDir(t);
  await writeLocalState(dir);

  const falla: DpapiUnprotect = async () => {
    throw new Error('No se pudo descifrar la clave de Local State con DPAPI.');
  };
  await assert.rejects(
    createOsCrypt(dir, falla),
    (error: unknown) => error instanceof Error
      && error.message.endsWith('Abre Memento independiente una vez para regenerar Local State.'),
  );
  await assert.rejects(
    createOsCrypt(dir, falla, 'To-do'),
    (error: unknown) => error instanceof Error
      && error.message.endsWith('Abre To-do independiente una vez para regenerar Local State.'),
  );
});
