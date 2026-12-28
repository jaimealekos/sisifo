// Normalización y validación de rutas de vault, con las mismas reglas que server-paths.

import { InvalidPathError } from '../errors.ts';
import { t } from '../i18n/index.ts';

export type PathRule =
  | 'empty'
  | 'absolute'
  | 'trailing_slash'
  | 'path_too_long'
  | 'empty_segment'
  | 'control_char'
  | 'forbidden_char'
  | 'dot_segment'
  | 'trailing_dot_space'
  | 'reserved_name'
  | 'segment_too_long';

const MAX_PATH_BYTES = 1024;
const MAX_SEGMENT_BYTES = 255;
const FORBIDDEN_CHARS = '<>:"\\|?*';
const RESERVED_NAMES = new Set(['CON', 'PRN', 'AUX', 'NUL']);
const RESERVED_NUMBERED = /^(COM|LPT)[1-9]$/;
const EXCLUDED_FILE_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** NFC. No cambia nada más. */
export function normalizePath(p: string): string {
  return p.normalize('NFC');
}

/** Convierte una ruta relativa del sistema (con `\` en Windows) a ruta de vault: `\`→`/` y NFC. */
export function toVaultPath(osRelative: string): string {
  return normalizePath(osRelative.replace(/\\/g, '/'));
}

function hasControlChar(segment: string): boolean {
  for (const char of segment) {
    const codePoint = char.codePointAt(0);
    if (codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f)) return true;
  }
  return false;
}

function findForbiddenChar(segment: string): string | null {
  for (const char of segment) {
    if (FORBIDDEN_CHARS.includes(char)) return char;
  }
  return null;
}

function reservedBase(segment: string): string | null {
  const dot = segment.indexOf('.');
  const base = (dot === -1 ? segment : segment.slice(0, dot)).toUpperCase();
  if (RESERVED_NAMES.has(base) || RESERVED_NUMBERED.test(base)) return base;
  return null;
}

function checkSegment(segment: string): { rule: PathRule; detail: string } | null {
  if (segment === '') {
    return { rule: 'empty_segment', detail: t('hay un segmento vacío (dos «/» seguidos)') };
  }
  if (hasControlChar(segment)) {
    return { rule: 'control_char', detail: t('contiene un carácter de control') };
  }
  const forbidden = findForbiddenChar(segment);
  if (forbidden !== null) {
    return { rule: 'forbidden_char', detail: t('el carácter «{char}» no está permitido en Windows', { char: forbidden }) };
  }
  if (segment === '.' || segment === '..') {
    return { rule: 'dot_segment', detail: t('el segmento «.» o «..» no está permitido') };
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    return { rule: 'trailing_dot_space', detail: t('el segmento no puede acabar con «.» ni con espacio') };
  }
  const reserved = reservedBase(segment);
  if (reserved !== null) {
    return { rule: 'reserved_name', detail: t('el nombre «{name}» está reservado en Windows', { name: reserved }) };
  }
  if (byteLength(segment) > MAX_SEGMENT_BYTES) {
    return { rule: 'segment_too_long', detail: t('el segmento supera los 255 bytes') };
  }
  return null;
}

/** null si es válida; si no, la regla que falla y un detalle en castellano. Valida sobre normalizePath(p). */
export function checkPath(p: string): { rule: PathRule; detail: string } | null {
  const normalized = normalizePath(p);
  if (normalized === '') {
    return { rule: 'empty', detail: t('la ruta está vacía') };
  }
  if (normalized.startsWith('/')) {
    return { rule: 'absolute', detail: t('la ruta no puede empezar por «/»') };
  }
  if (normalized.endsWith('/')) {
    return { rule: 'trailing_slash', detail: t('la ruta no puede acabar con «/»') };
  }
  if (byteLength(normalized) > MAX_PATH_BYTES) {
    return { rule: 'path_too_long', detail: t('la ruta supera los 1024 bytes') };
  }
  for (const segment of normalized.split('/')) {
    const failure = checkSegment(segment);
    if (failure !== null) return failure;
  }
  return null;
}

/** Devuelve normalizePath(p) o lanza InvalidPathError (core/src/errors.ts) con reason = detail. */
export function validatePath(p: string): string {
  const failure = checkPath(p);
  if (failure !== null) throw new InvalidPathError(p, failure.detail);
  return normalizePath(p);
}

/** normalizePath(p).toLowerCase(). */
export function pathKey(p: string): string {
  return normalizePath(p).toLowerCase();
}

/** true si la ruta no se sincroniza nunca (lista de abajo). Recibe ruta de vault ya normalizada. */
export function isSyncExcluded(p: string): boolean {
  const lower = p.toLowerCase();
  if (lower.startsWith('.trash/')) return true;
  if (lower.startsWith('.codice/local/')) return true;
  if (lower.startsWith('.codice/')) {
    const rest = lower.slice('.codice/'.length);
    if (rest.startsWith('workspace-') && rest.endsWith('.json') && !rest.includes('/')) return true;
  }
  const lastSegment = lower.slice(lower.lastIndexOf('/') + 1);
  return lastSegment.endsWith('.codice-tmp') || EXCLUDED_FILE_NAMES.has(lastSegment);
}

/** Carpeta padre ('' para la raíz), nombre y extensión en minúsculas sin punto ('' si no tiene). */
export function splitPath(p: string): { dir: string; name: string; ext: string } {
  const slash = p.lastIndexOf('/');
  const dir = slash === -1 ? '' : p.slice(0, slash);
  const name = slash === -1 ? p : p.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return { dir, name, ext };
}
