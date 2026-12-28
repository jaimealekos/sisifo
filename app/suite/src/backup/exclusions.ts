// Qué no entra en la copia de la carpeta de datos: cachés, bloqueos, registros, estado del
// navegador y, si no se piden, las contraseñas.

import { KEPT_BROWSER_ITEMS, SUITE_DIR } from './layout.ts';

const ANYWHERE = new Set([
  'cache',
  'code cache',
  'gpucache',
  'dawngraphitecache',
  'dawnwebgpucache',
  'gpupersistentcache',
  'grshadercache',
  'shadercache',
  'blob_storage',
  'crashpad',
  'partitions',
  'lockfile',
  'app.lock',
  'singletonlock',
]);

/** Solo en la carpeta de Sísifo: sesión del navegador, que además tiene ficheros bloqueados. */
const SUITE_ONLY = new Set([
  ...KEPT_BROWSER_ITEMS.map((name) => name.toLowerCase()),
  'network',
  'local storage',
  'session storage',
  'shared dictionary',
  'dictionaries',
  'devtoolsactiveport',
]);
const SUITE_PREFIXES = ['dips', 'declarative_performance_observer.db'];

/** Índice de sincronización de una carpeta de notas de Codice. */
const SYNC_INDEX = '/.codice/local/index.json';

/**
 * El índice de sincronización no se copia ni se restaura: con uno que no cuadre con las notas, la
 * primera sincronización tomaría las que faltan por borradas y las borraría del servidor. Sin él,
 * Codice compara y fusiona.
 */
export function isSyncIndex(parts: readonly string[]): boolean {
  return `/${parts.join('/')}`.toLowerCase().endsWith(SYNC_INDEX);
}

const SECRETS = /^secrets\.(json|key)/i;

/** `parts`: ruta relativa a la carpeta de datos, por partes. */
export function isExcluded(parts: readonly string[], includeSecrets: boolean): boolean {
  const name = (parts.at(-1) ?? '').toLowerCase();
  if (!includeSecrets && parts.length === 2 && SECRETS.test(name)) return true;
  if (ANYWHERE.has(name) || name.startsWith('app.lock.') || name.endsWith('.log')) return true;
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== SUITE_DIR.toLowerCase()) return false;
  return SUITE_ONLY.has(name) || SUITE_PREFIXES.some((prefix) => name.startsWith(prefix));
}
