// Cuentas de correo: contrato de datos, normalización tolerante e ids nuevos.
// Sin Electron; la sesión y la invitada de cada cuenta viven en `account-runtime.ts`.

import { randomBytes } from 'node:crypto';
import { isProviderId, type ProviderId } from './providers.ts';

export const MAX_ACCOUNTS = 6;

/** Cuenta de correo configurada. `label` vacío significa sin nombre. */
export interface MailAccount {
  id: string;
  provider: ProviderId;
  label: string;
  partition: string;
}

/** Cuenta heredada de la instalación de una sola cuenta (conserva su sesión). */
export function legacyAccount(): MailAccount {
  return { id: 'gmail', provider: 'gmail', label: '', partition: 'persist:gmail' };
}

/** Cuenta nueva con id `m-` + 8 hex aleatorios y su partición propia. */
export function createAccount(provider: ProviderId, existing: readonly MailAccount[] = []): MailAccount {
  const used = new Set(existing.map((account) => account.id));
  let id = '';
  do {
    id = `m-${randomBytes(4).toString('hex')}`;
  } while (used.has(id));
  return { id, provider, label: '', partition: `persist:mail-${id}` };
}

function warn(message: string): void {
  console.warn(`Gmail: ${message}`);
}

/**
 * Descarta cuentas con forma inválida, proveedor desconocido, id o partición repetidos,
 * o partición que no corresponde a la cuenta; tope 6. La heredada `gmail` nunca se descarta por su
 * proveedor o partición: se repara, porque su sesión sigue en `persist:gmail`.
 */
export function normalizeAccounts(value: unknown): MailAccount[] {
  if (!Array.isArray(value)) return [];
  const accounts: MailAccount[] = [];
  const ids = new Set<string>();
  const partitions = new Set<string>();
  for (const raw of value) {
    if (accounts.length >= MAX_ACCOUNTS) {
      warn(`se descartaron cuentas por superar el máximo de ${MAX_ACCOUNTS}.`);
      break;
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      warn('se descartó una cuenta con forma inválida.');
      continue;
    }
    const record = raw as Record<string, unknown>;
    const id = typeof record['id'] === 'string' && record['id'].trim() !== '' ? record['id'] : null;
    if (id === null) {
      warn('se descartó una cuenta sin id válido.');
      continue;
    }
    if (ids.has(id)) {
      warn(`se descartó la cuenta repetida «${id}».`);
      continue;
    }
    if (id === 'gmail') {
      const legacy = legacyAccount();
      if (record['provider'] !== legacy.provider || record['partition'] !== legacy.partition) {
        warn('se reparó la cuenta «gmail»: su proveedor o su partición no eran los suyos.');
      }
      if (typeof record['label'] === 'string') legacy.label = record['label'];
      ids.add(id);
      partitions.add(legacy.partition);
      accounts.push(legacy);
      continue;
    }
    const provider = record['provider'];
    if (!isProviderId(provider)) {
      warn(`se descartó la cuenta «${id}» con proveedor desconocido.`);
      continue;
    }
    const partition = record['partition'];
    const expectedPartition = `persist:mail-${id}`;
    if (typeof partition !== 'string' || partition === '') {
      warn(`se descartó la cuenta «${id}» sin partición válida.`);
      continue;
    }
    if (partitions.has(partition)) {
      warn(`se descartó la cuenta «${id}» con la partición repetida «${partition}».`);
      continue;
    }
    if (partition !== expectedPartition) {
      warn(`se descartó la cuenta «${id}» con la partición «${partition}» en lugar de «${expectedPartition}».`);
      continue;
    }
    let label = '';
    if (typeof record['label'] === 'string') label = record['label'];
    else if (record['label'] !== undefined) warn(`la cuenta «${id}» tenía un nombre inválido; queda sin nombre.`);
    ids.add(id);
    partitions.add(partition);
    accounts.push({ id, provider, label, partition });
  }
  return accounts;
}

/** Activa la cuenta indicada si existe; si no, la primera (o ninguna). */
export function normalizeActiveAccount(value: unknown, accounts: readonly MailAccount[]): string | null {
  if (typeof value === 'string' && accounts.some((account) => account.id === value)) return value;
  return accounts[0]?.id ?? null;
}

/** Nombre para renombrar: sin espacios sobrantes y como máximo 40 caracteres. */
export function normalizeLabel(label: string): string {
  return label.trim().slice(0, 40);
}
