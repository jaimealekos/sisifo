// Argumentos de arranque de Sísifo y construcción de los --accion. Lógica pura.

import type { TrayEntry } from './suite-contract.ts';

const APP_ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const ENTRY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const MAX_MAILTO_LENGTH = 4096;
const ALLOWED_MAILTO_FIELDS = new Set(['to', 'cc', 'bcc', 'subject', 'body']);
const CONTROL_PATTERN = /[\u0000-\u001f\u007f]/;
/** El texto del mensaje sí puede llevar tabuladores y saltos de línea. */
const BODY_CONTROL_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export interface LaunchApp {
  id: string;
  trayEntries: readonly TrayEntry[];
}

export interface LaunchContext {
  /** Apps registradas (con sus entradas de bandeja). */
  apps: readonly LaunchApp[];
  /** Comprueba si una ruta existe; en la app real, `fs.existsSync`. */
  exists: (path: string) => boolean;
}

export type LaunchAction =
  | { kind: 'command'; appId: string; entryId: string }
  | { kind: 'open'; appId: string; target: string };

/** Construye el argumento de una acción de bandeja: `--accion=<app>:<entrada>`. */
export function actionArg(appId: string, entryId: string): string {
  if (!APP_ID_PATTERN.test(appId) || !ENTRY_ID_PATTERN.test(entryId)) {
    throw new Error(`La acción «${appId}:${entryId}» no es válida.`);
  }
  return `--accion=${appId}:${entryId}`;
}

function parseCommand(value: string, apps: readonly LaunchApp[]): LaunchAction | null {
  if (!value.includes(':')) return null;
  const parts = value.split(':');
  if (parts.length !== 2) return null;
  const [appId, entryId] = parts;
  if (appId === undefined || entryId === undefined) return null;
  if (!APP_ID_PATTERN.test(appId) || !ENTRY_ID_PATTERN.test(entryId)) return null;
  const app = apps.find((candidate) => candidate.id === appId);
  if (app === undefined) return null;
  if (!app.trayEntries.some((entry) => entry.id === entryId)) return null;
  return { kind: 'command', appId, entryId };
}

function isSafeFilePath(value: string): boolean {
  if (value.length === 0 || CONTROL_PATTERN.test(value)) return false;
  // Rutas de red, también con barras mezcladas: comprobar si existen ya saldría a la red.
  if (/^[\\/]{2}/.test(value)) return false;
  const absolute = /^([A-Za-z]:)?[\\/]/.test(value);
  if (!absolute) return false;
  return !value.split(/[\\/]/).includes('..');
}

function parseFileTarget(value: string, context: LaunchContext): LaunchAction | null {
  if (!isSafeFilePath(value)) return null;
  const lower = value.toLowerCase();
  let appId: string;
  if (lower.endsWith('.ics')) appId = 'memento';
  else if (lower.endsWith('.vcf')) appId = 'contactos';
  else return null;
  if (!context.exists(value)) return null;
  return { kind: 'open', appId, target: value };
}

function isValidAddressList(raw: string): boolean {
  if (raw.length === 0) return false;
  const decoded = decodeURIComponent(raw);
  return decoded.split(',').every((address) => EMAIL_PATTERN.test(address.trim()));
}

function isValidMailto(value: string): boolean {
  if (value.length > MAX_MAILTO_LENGTH) return false;
  if (!/^mailto:/i.test(value)) return false;
  if (/[\s<>"\\]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.includes('#')) return false;
  const rest = value.slice('mailto:'.length);
  const queryAt = rest.indexOf('?');
  const addressPart = queryAt >= 0 ? rest.slice(0, queryAt) : rest;
  const query = queryAt >= 0 ? rest.slice(queryAt + 1) : null;
  if (queryAt >= 0 && (query === null || query.length === 0)) return false;
  if (addressPart.length > 0) {
    try {
      if (!isValidAddressList(addressPart)) return false;
    } catch {
      return false;
    }
  }
  if (query === null) return addressPart.length > 0;
  const seen = new Set<string>();
  for (const pair of query.split('&')) {
    const equalsAt = pair.indexOf('=');
    if (equalsAt <= 0) return false;
    const key = pair.slice(0, equalsAt).toLowerCase();
    const rawValue = pair.slice(equalsAt + 1);
    if (!ALLOWED_MAILTO_FIELDS.has(key)) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawValue);
    } catch {
      return false;
    }
    if (key === 'to' || key === 'cc' || key === 'bcc') {
      if (!isValidAddressList(rawValue)) return false;
    } else if ((key === 'body' ? BODY_CONTROL_PATTERN : CONTROL_PATTERN).test(decoded)) {
      return false;
    }
  }
  return true;
}

/**
 * Interpreta los argumentos de arranque o de `second-instance`. Devuelve la primera acción
 * válida o null si no hay ninguna.
 */
export function parseLaunch(argv: readonly string[], context: LaunchContext): LaunchAction | null {
  for (const arg of argv) {
    if (arg.startsWith('--accion=')) {
      const action = parseCommand(arg.slice('--accion='.length), context.apps);
      if (action !== null) return action;
      continue;
    }
    if (/^mailto:/i.test(arg)) {
      if (isValidMailto(arg)) return { kind: 'open', appId: 'gmail', target: arg };
      continue;
    }
    const file = parseFileTarget(arg, context);
    if (file !== null) return file;
  }
  return null;
}
