// Cifrado de `secrets.json`. Hay dos modos, y los distingue la presencia de `secrets.key`:
// - Protegido por Windows (sin `secrets.key`, por defecto): `safeStorage`, atado al usuario.
// - Portátil (con `secrets.key`): la clave va junto a los datos y copiar la carpeta basta para
//   que los secretos valgan en otro equipo o tras formatear. Contrapartida: quien tenga la
//   carpeta entera puede descifrarlos. Formato: `k1` + nonce(12) + cifrado + tag(16),
//   AES-256-GCM en base64.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '../i18n/index.ts';
import type { HostCrypto, TextCrypto } from './secrets.ts';

export const KEY_FILE = 'secrets.key';
const PREFIX = 'k1';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function isEexist(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'EEXIST';
}

async function readKey(file: string): Promise<Buffer | null> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
  const key = Buffer.from(raw.trim(), 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(t('La clave de {file} mide {length} bytes en vez de {expected}; el fichero está dañado.', {
      file,
      length: key.length,
      expected: KEY_BYTES,
    }));
  }
  return key;
}

/** Lee la clave de `<dataDir>\secrets.key` o la crea (aleatoria) si no existe. */
export async function loadOrCreateKey(dataDir: string): Promise<Buffer> {
  const file = join(dataDir, KEY_FILE);
  const existing = await readKey(file);
  if (existing !== null) return existing;
  await mkdir(dataDir, { recursive: true });
  const key = randomBytes(KEY_BYTES);
  try {
    // Creación exclusiva: si otro proceso la creó a la vez, gana la suya.
    await writeFile(file, `${key.toString('base64')}\n`, { encoding: 'utf8', flag: 'wx' });
    return key;
  } catch (error) {
    if (!isEexist(error)) throw error;
    const other = await readKey(file);
    if (other === null) throw error;
    return other;
  }
}

export function fileCrypto(key: Buffer): TextCrypto {
  return {
    available: () => true,
    encrypt: (text) => {
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([Buffer.from(PREFIX, 'ascii'), nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
    },
    decrypt: (b64) => {
      const data = Buffer.from(b64, 'base64');
      if (data.subarray(0, PREFIX.length).toString('ascii') !== PREFIX || data.length < PREFIX.length + NONCE_BYTES + TAG_BYTES) {
        throw new Error(t('Secreto con un formato desconocido (no es «k1»).'));
      }
      const nonce = data.subarray(PREFIX.length, PREFIX.length + NONCE_BYTES);
      const ciphertext = data.subarray(PREFIX.length + NONCE_BYTES, data.length - TAG_BYTES);
      const decipher = createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    },
  };
}

/** true si el secreto se cifró con `fileCrypto`; los de Windows llevan otro prefijo. */
function isPortableSecret(b64: string): boolean {
  return Buffer.from(b64, 'base64').subarray(0, PREFIX.length).toString('ascii') === PREFIX;
}

/**
 * Cifrado de los secretos de `dataDir`: con su `secrets.key` si existe, con el del sistema si
 * no. Descifra los dos formatos, así que un cambio de modo a medias no pierde secretos.
 */
export async function createHostCrypto(dataDir: string, system: TextCrypto): Promise<HostCrypto> {
  const existing = await readKey(join(dataDir, KEY_FILE));
  let file = existing === null ? null : fileCrypto(existing);
  let portable = file !== null;
  return {
    available: () => portable || system.available(),
    encrypt: (text) => (portable && file !== null ? file : system).encrypt(text),
    decrypt: (b64) => {
      if (!isPortableSecret(b64)) return system.decrypt(b64);
      if (file === null) throw new Error(t('Falta {file}: no se puede descifrar el secreto.', { file: KEY_FILE }));
      return file.decrypt(b64);
    },
    portable: () => portable,
    setPortable: async (next) => {
      if (next) file ??= fileCrypto(await loadOrCreateKey(dataDir));
      else if (!system.available()) {
        throw new Error(t('Windows no puede proteger las contraseñas en este equipo; siguen en modo portátil.'));
      }
      portable = next;
    },
    discardKey: async () => {
      await rm(join(dataDir, KEY_FILE), { force: true });
      file = null;
    },
  };
}
