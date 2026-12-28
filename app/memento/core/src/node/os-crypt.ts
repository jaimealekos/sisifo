// Cifrado de `secrets.json` compatible con safeStorage/OSCrypt de Windows.
// Cuando la app está alojada en un anfitrión (userData ≠ dataDir), no puede usar `safeStorage`;
// este módulo lee la clave AES-256 de `<dataDir>\Local State` (`os_crypt.encrypted_key`,
// base64 = «DPAPI» + blob DPAPI), descifra el blob con DPAPI (inyectado) y cifra con el mismo
// formato que Electron: `v10` + nonce(12) + ciphertext + tag(16) (AES-256-GCM, `node:crypto`).

import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '../i18n/index.ts';

const DPAPI_PREFIX = 'DPAPI';
const CIPHERTEXT_PREFIX = 'v10';
const LOCAL_STATE_FILE = 'Local State';
const POWERSHELL = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
);
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const MIN_CIPHERTEXT_BYTES = CIPHERTEXT_PREFIX.length + NONCE_BYTES + TAG_BYTES;

/** Cifrado del sistema con clave os_crypt (equivalente a `safeStorage`). */
export interface OsCrypt {
  available(): boolean;
  encrypt(text: string): string; // base64
  decrypt(b64: string): string;
}

/**
 * Descifra un blob DPAPI del usuario actual. Se inyecta en las pruebas; en producción lo
 * resuelve `unprotectWithPowerShell` una sola vez por arranque.
 */
export type DpapiUnprotect = (blob: Buffer) => Promise<Buffer>;

/** Descifra el blob DPAPI con `ProtectedData::Unprotect` de .NET vía PowerShell. */
export const unprotectWithPowerShell: DpapiUnprotect = (blob) =>
  new Promise((resolve, reject) => {
    const script = [
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;',
      'Add-Type -AssemblyName System.Security;',
      '$in=[Console]::In.ReadToEnd().Trim();',
      '$b=[Convert]::FromBase64String($in);',
      '$p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,\'CurrentUser\');',
      '[Console]::Out.Write([Convert]::ToBase64String($p))',
    ].join(' ');
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (error) => {
      reject(new Error(t('No se pudo lanzar PowerShell para descifrar la clave de Local State: {detail}', {
        detail: error.message,
      })));
    });
    child.on('close', (code) => {
      if (code !== 0) {
        const detail = Buffer.concat(err).toString('utf8').trim();
        reject(new Error(t('No se pudo descifrar la clave de Local State con DPAPI (PowerShell salió con {code}): {detail}.', {
          code: String(code),
          detail,
        })));
        return;
      }
      resolve(Buffer.from(Buffer.concat(out).toString('utf8').trim(), 'base64'));
    });
    child.stdin.on('error', reject);
    child.stdin.end(blob.toString('base64'));
  });

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Devuelve el blob DPAPI de `os_crypt.encrypted_key`. `null` si `Local State` no trae clave
 * os_crypt (el llamante debe usar `safeStorage`). Lanza si el contenido no es válido.
 */
export function parseEncryptedKey(localState: string): Buffer | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(localState) as unknown;
  } catch {
    throw new Error(t('«Local State» no es JSON válido; no se puede obtener la clave os_crypt.'));
  }
  const record = asRecord(parsed);
  const osCrypt = record === null ? null : asRecord(record['os_crypt']);
  const encoded = osCrypt?.['encrypted_key'];
  if (typeof encoded !== 'string') return null;
  const raw = Buffer.from(encoded, 'base64');
  if (raw.subarray(0, DPAPI_PREFIX.length).toString('ascii') !== DPAPI_PREFIX) {
    throw new Error(t('La clave «os_crypt.encrypted_key» de Local State no empieza por «DPAPI».'));
  }
  return raw.subarray(DPAPI_PREFIX.length);
}

function encryptV10(key: Buffer, text: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([
    Buffer.from(CIPHERTEXT_PREFIX, 'ascii'),
    nonce,
    ciphertext,
    cipher.getAuthTag(),
  ]).toString('base64');
}

function decryptV10(key: Buffer, b64: string): string {
  const data = Buffer.from(b64, 'base64');
  const prefix = data.subarray(0, CIPHERTEXT_PREFIX.length).toString('ascii');
  if (prefix !== CIPHERTEXT_PREFIX) {
    throw new Error(t('Datos cifrados con un prefijo desconocido «{prefix}» (se esperaba «{expected}»).', {
      prefix,
      expected: CIPHERTEXT_PREFIX,
    }));
  }
  if (data.length < MIN_CIPHERTEXT_BYTES) {
    throw new Error(t('Los datos cifrados son más cortos que el formato OSCrypt «v10».'));
  }
  const nonce = data.subarray(CIPHERTEXT_PREFIX.length, CIPHERTEXT_PREFIX.length + NONCE_BYTES);
  const ciphertext = data.subarray(CIPHERTEXT_PREFIX.length + NONCE_BYTES, data.length - TAG_BYTES);
  const tag = data.subarray(data.length - TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Construye el `OsCrypt` leyendo la clave de `<dataDir>\Local State`, o `null` si la carpeta
 * no tiene `Local State` o este no trae os_crypt (el llamante cae a `safeStorage`).
 * Si DPAPI falla, el mensaje original termina indicando cómo regenerar Local State.
 */
export async function createOsCrypt(
  dataDir: string,
  unprotect: DpapiUnprotect,
  appName = 'Memento',
): Promise<OsCrypt | null> {
  let localState: string;
  try {
    localState = await readFile(join(dataDir, LOCAL_STATE_FILE), 'utf8');
  } catch (error) {
    if (isEnoent(error)) return null;
    throw error;
  }
  const blob = parseEncryptedKey(localState);
  if (blob === null) return null;
  let key: Buffer;
  try {
    key = await unprotect(blob);
  } catch (error) {
    throw new Error(t('{detail} Abre {app} independiente una vez para regenerar Local State.', {
      detail: errorMessage(error),
      app: appName,
    }), { cause: error });
  }
  if (key.length !== KEY_BYTES) {
    throw new Error(t('La clave os_crypt descifrada mide {length} bytes en vez de {expected}; Local State no es válido.', {
      length: key.length,
      expected: KEY_BYTES,
    }));
  }
  return {
    available: () => true,
    encrypt: (text) => encryptV10(key, text),
    decrypt: (b64) => decryptV10(key, b64),
  };
}
