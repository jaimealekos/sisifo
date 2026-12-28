// Validadores de los argumentos que cruzan el IPC y comprobaciones de origen.
// No importa `electron`: se puede probar con Node a secas.

import { checkPath } from '@codice/core';
import type { DeviceSettings, RemoteVaultInfo, VaultRef } from '../../app/src/platform.ts';
import { t } from './i18n/index.ts';

/** Lanza un fallo de argumento con el canal y el detalle del problema. */
export function invalid(channel: string, detail: string): never {
  throw new Error(t('Argumento no válido en «{channel}»: {detail}.', { channel, detail }));
}

export function asRecord(value: unknown, channel: string, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(channel, t('{label} debe ser un objeto', { label }));
  }
  return value as Record<string, unknown>;
}

export function asString(value: unknown, channel: string, label: string): string {
  if (typeof value !== 'string') invalid(channel, t('{label} debe ser texto', { label }));
  return value;
}

export function asUint8Array(value: unknown, channel: string, label: string): Uint8Array {
  if (!(value instanceof Uint8Array)) invalid(channel, t('{label} debe ser un Uint8Array', { label }));
  return value;
}

export function asStringArray(value: unknown, channel: string, label: string): string[] {
  if (!Array.isArray(value)) invalid(channel, t('{label} debe ser una lista de textos', { label }));
  return value.map((item) => asString(item, channel, label));
}

export function asVaultRef(value: unknown, channel: string): VaultRef {
  const record = asRecord(value, channel, 'ref');
  const localId = record.localId;
  const name = record.name;
  const folder = record.folder;
  const remoteVaultId = record.remoteVaultId;
  if (typeof localId !== 'string') invalid(channel, t('localId debe ser texto'));
  if (typeof name !== 'string') invalid(channel, t('name debe ser texto'));
  if (folder !== null && typeof folder !== 'string') invalid(channel, t('folder debe ser texto o null'));
  if (remoteVaultId !== null && typeof remoteVaultId !== 'string') {
    invalid(channel, t('remoteVaultId debe ser texto o null'));
  }
  return { localId, name, folder, remoteVaultId };
}

export function asRemoteVault(value: unknown, channel: string): RemoteVaultInfo {
  const record = asRecord(value, channel, 'remote');
  const id = record.id;
  const name = record.name;
  const files = record.files;
  if (typeof id !== 'string') invalid(channel, t('id debe ser texto'));
  if (typeof name !== 'string') invalid(channel, t('name debe ser texto'));
  if (typeof files !== 'number') invalid(channel, t('files debe ser un número'));
  return { id, name, files };
}

export function asSettings(value: unknown, channel: string): DeviceSettings {
  return asRecord(value, channel, 'settings') as unknown as DeviceSettings;
}

/** Un nombre de vault es un único segmento válido de ruta (sin `..`, separadores ni reservados). */
export function assertVaultName(name: string, channel: string): void {
  if (name === '') invalid(channel, t('el nombre no puede estar vacío'));
  if (name.includes('/') || name.includes('\\')) invalid(channel, t('el nombre no puede contener separadores'));
  const failure = checkPath(name);
  if (failure !== null) invalid(channel, failure.detail);
}

/** true si `raw` es http, https o mailto. */
export function isExternalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/** true si `url` comparte origen y protocolo con la página actual (en `file:` solo la misma página). */
export function isOwnOrigin(url: string, current: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(current);
    if (target.origin !== base.origin || target.protocol !== base.protocol) return false;
    // En `file:` el origen es opaco: no se permite saltar a otro fichero local.
    return target.protocol !== 'file:' || target.pathname === base.pathname;
  } catch {
    return false;
  }
}
