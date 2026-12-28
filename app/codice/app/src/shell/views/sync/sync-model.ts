// Lógica pura de la vista «Sincronización».
// Sin React ni acceso al DOM: agrupaciones, recuentos, cubos de actividad, filtros y textos.

import type { FileSyncKind, FileSyncState, SyncLogAction, SyncLogEntry, SyncStatus } from '@codice/core';
import { locale, msg, t } from '../../../i18n/index.ts';

/** Ruta reservada de la pestaña de sincronización (no choca con ficheros: `checkPath` rechaza `:`). */
export const SYNC_VIEW_PATH = ':sync';

/** Título visible de la pestaña y de la vista. */
export const SYNC_VIEW_TITLE = msg('Sincronización');

/** Tamaño de cada cubo de la tira de actividad: media hora. */
export const ACTIVITY_BUCKET_MS = 30 * 60 * 1000;

/** Número de cubos de la tira de actividad: 48 medias horas = 24 h. */
export const ACTIVITY_BUCKETS = 48;

/** Ficheros a partir de los cuales las teselas del mapa se pintan más pequeñas. */
export const MAP_DENSE_THRESHOLD = 3000;

/** Tiempo durante el cual una tesela recién sincronizada brilla. */
export const RECENT_MS = 60 * 1000;

const KIND_LABELS: Record<FileSyncKind, { one: string; many: string }> = {
  synced: { one: msg('sincronizado'), many: msg('sincronizados') },
  pending: { one: msg('pendiente'), many: msg('pendientes') },
  failed: { one: msg('con error'), many: msg('con error') },
  conflict: { one: msg('en conflicto'), many: msg('en conflicto') },
  excluded: { one: msg('excluido'), many: msg('excluidos') },
};

const KIND_WORDS: Record<FileSyncKind, string> = {
  synced: msg('Sincronizado'),
  pending: msg('Pendiente'),
  failed: msg('Con error'),
  conflict: msg('En conflicto'),
  excluded: msg('Excluido'),
};

const ACTION_LABELS: Record<SyncLogAction, string> = {
  uploaded: msg('Subido'),
  downloaded: msg('Bajado'),
  moved: msg('Movido'),
  'deleted-remote': msg('Borrado en el servidor'),
  'deleted-local': msg('Borrado aquí'),
  merged: msg('Fusionado'),
  conflict: msg('Conflicto'),
  failed: msg('Falló'),
  'retry-ok': msg('Recuperado'),
  excluded: msg('Excluido'),
  'cycle-start': msg('Ciclo'),
  'cycle-end': msg('Ciclo'),
  reset: msg('Se vuelve a comparar todo'),
  offline: msg('Sin conexión'),
  online: msg('En línea'),
};

const FIRST_LEVEL_SPECIAL = new Set(['.obsidian', '.codice', '.trash']);

/** Recuento de ficheros por estado. */
export interface SyncCounts {
  synced: number;
  pending: number;
  failed: number;
  conflict: number;
  excluded: number;
  total: number;
}

/** Grupo del mapa: una carpeta de primer nivel (o la raíz) con sus ficheros. */
export interface FolderGroup {
  /** Ruta de la carpeta; '' para la raíz. */
  path: string;
  label: string;
  files: FileSyncState[];
  failed: number;
  /** Las carpetas internas (`.obsidian`, `.codice`, `.trash`) salen plegadas. */
  collapsed: boolean;
}

/** Cubo de la tira de actividad: subidas, bajadas y fallos en media hora. */
export interface ActivityBucket {
  start: number;
  end: number;
  up: number;
  down: number;
  errors: number;
}

/** Filtros de la barra de herramientas del registro. */
export type SyncLogFilter = 'all' | 'up' | 'down' | 'failed' | 'cycle';

export const LOG_FILTERS: { id: SyncLogFilter; label: string }[] = [
  { id: 'all', label: msg('Todo') },
  { id: 'up', label: msg('Subidas') },
  { id: 'down', label: msg('Bajadas') },
  { id: 'failed', label: msg('Fallos') },
  { id: 'cycle', label: msg('Ciclos') },
];

export interface LogFilterOptions {
  filter: SyncLogFilter;
  query?: string;
  path?: string | null;
}

/** Recuento por estado; `total` es la suma. */
export function countByKind(files: readonly FileSyncState[]): SyncCounts {
  const counts: SyncCounts = { synced: 0, pending: 0, failed: 0, conflict: 0, excluded: 0, total: files.length };
  for (const file of files) counts[file.kind] += 1;
  return counts;
}

/** Etiqueta de la leyenda, en singular si el recuento es 1. */
export function kindLabel(kind: FileSyncKind, count: number): string {
  return t(count === 1 ? KIND_LABELS[kind].one : KIND_LABELS[kind].many);
}

/** Estado de un fichero en palabras, para el tooltip del mapa. */
export function kindWord(kind: FileSyncKind): string {
  return t(KIND_WORDS[kind]);
}

/** Carpeta de primer nivel de una ruta; '' si está en la raíz. */
export function topFolder(path: string): string {
  const slash = path.indexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

/**
 * Agrupa por carpeta de primer nivel, ordenado como un mapa de desfragmentación:
 * la raíz primero, luego las carpetas por nombre y al final `.obsidian`, `.codice` y `.trash`,
 * estas últimas plegadas. Dentro de cada grupo, los ficheros van por ruta.
 */
export function groupByFolder(files: readonly FileSyncState[]): FolderGroup[] {
  const groups = new Map<string, FileSyncState[]>();
  for (const file of files) {
    const folder = topFolder(file.path);
    const list = groups.get(folder);
    if (list === undefined) groups.set(folder, [file]);
    else list.push(file);
  }

  const toGroup = (path: string): FolderGroup => {
    const list = (groups.get(path) ?? []).slice().sort((a, b) => a.path.localeCompare(b.path, locale()));
    return {
      path,
      label: path === '' ? t('Raíz del vault') : path,
      files: list,
      failed: list.filter((file) => file.kind === 'failed').length,
      collapsed: FIRST_LEVEL_SPECIAL.has(path),
    };
  };

  // La raíz siempre está presente, aunque no tenga ficheros, para que el mapa nunca quede vacío.
  const roots: FolderGroup[] = [toGroup('')];
  const names = [...groups.keys()]
    .filter((path) => path !== '' && !FIRST_LEVEL_SPECIAL.has(path))
    .sort((a, b) => a.localeCompare(b, locale()));
  const middle = names.map(toGroup);
  const special = [...FIRST_LEVEL_SPECIAL].filter((path) => groups.has(path)).map(toGroup);
  return [...roots, ...middle, ...special];
}

/**
 * 48 cubos de media hora que cubren las últimas 24 h hasta `now`. `up` y `down` cuentan
 * entradas por dirección; `errors` cuenta las acciones `failed`.
 */
export function activityBuckets(
  entries: readonly SyncLogEntry[],
  now: number,
  bucketCount = ACTIVITY_BUCKETS,
  bucketMs = ACTIVITY_BUCKET_MS,
): ActivityBucket[] {
  const start = now - bucketCount * bucketMs;
  const buckets: ActivityBucket[] = [];
  for (let index = 0; index < bucketCount; index += 1) {
    const from = start + index * bucketMs;
    buckets.push({ start: from, end: from + bucketMs, up: 0, down: 0, errors: 0 });
  }
  for (const entry of entries) {
    if (entry.at < start || entry.at >= now) continue;
    const raw = Math.floor((entry.at - start) / bucketMs);
    const index = Math.max(0, Math.min(bucketCount - 1, raw));
    const bucket = buckets[index];
    if (bucket === undefined) continue;
    // Los fallos no son ni subida ni bajada: solo cuentan en `errors`.
    if (entry.action === 'failed') {
      bucket.errors += 1;
    } else if (entry.direction === 'up') {
      bucket.up += 1;
    } else if (entry.direction === 'down') {
      bucket.down += 1;
    }
  }
  return buckets;
}

/** Filtra las entradas del registro por acción, texto (ruta, destino o detalle) y fichero. */
export function filterLog(entries: readonly SyncLogEntry[], options: LogFilterOptions): SyncLogEntry[] {
  const query = (options.query ?? '').trim().toLowerCase();
  const path = options.path ?? null;
  return entries.filter((entry) => {
    if (path !== null && entry.path !== path) return false;
    if (options.filter === 'up' && entry.direction !== 'up') return false;
    if (options.filter === 'down' && entry.direction !== 'down') return false;
    if (options.filter === 'failed' && entry.action !== 'failed') return false;
    if (options.filter === 'cycle' && !isCycleAction(entry.action)) return false;
    if (query !== '') {
      const fields = [entry.path ?? '', entry.to ?? '', entry.detail ?? ''].join(' ').toLowerCase();
      if (!fields.includes(query)) return false;
    }
    return true;
  });
}

function isCycleAction(action: SyncLogAction): boolean {
  return (
    action === 'cycle-start' ||
    action === 'cycle-end' ||
    action === 'reset' ||
    action === 'offline' ||
    action === 'online'
  );
}

/** Copia de las entradas en orden de presentación: la más reciente primero. */
export function newestFirst(entries: readonly SyncLogEntry[]): SyncLogEntry[] {
  return [...entries].reverse();
}

/** Texto plano del registro (una línea por entrada, la más reciente primero) para «Copiar registro». */
export function logToText(entries: readonly SyncLogEntry[], now: number): string {
  return newestFirst(entries)
    .map((entry) => {
      const parts = [formatClock(entry.at, now), directionMark(entry), actionLabel(entry.action)];
      if (entry.path !== undefined) parts.push(entry.path);
      if (entry.to !== undefined) parts.push(`→ ${entry.to}`);
      if (entry.detail !== undefined) parts.push(`· ${entry.detail}`);
      return parts.join(' ');
    })
    .join('\n');
}

/** Nombre en castellano de una acción del registro. */
export function actionLabel(action: SyncLogAction): string {
  return t(ACTION_LABELS[action] ?? action);
}

/** Marca de dirección de la fila: ↑ subida, ↓ bajada, ⟳ ciclo, ⚠ fallo. */
export function directionMark(entry: SyncLogEntry): string {
  if (entry.action === 'failed') return '⚠';
  if (isCycleAction(entry.action)) return '⟳';
  if (entry.direction === 'up') return '↑';
  if (entry.direction === 'down') return '↓';
  return '⟳';
}

/** Hora de una entrada: `14:03:21` si es de hoy; `6 oct 14:03` si no. */
export function formatClock(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const sameDay =
    date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  const hour = two(date.getHours());
  const minute = two(date.getMinutes());
  if (sameDay) return `${hour}:${minute}:${two(date.getSeconds())}`;
  const day = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(date);
  return `${day} ${hour}:${minute}`;
}

/** Hora y minuto `14:00`, para los tooltips de la tira de actividad. */
export function formatHourMinute(at: number): string {
  const date = new Date(at);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Tiempo relativo en castellano: «hace 12 s», «hace 3 min», «hace 2 h», «hace 1 d». */
export function formatRelative(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return t('hace {seconds} s', { seconds });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('hace {count} min', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('hace {count} h', { count: hours });
  return t('hace {count} d', { count: Math.round(hours / 24) });
}

/** Tamaño legible para la columna del registro. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${formatOneDecimal(kb)} kB`;
  return `${formatOneDecimal(kb / 1024)} MB`;
}

function formatOneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rounded);
}

/** Tono del pulso de la cabecera de salud. */
export type HealthTone = 'ok' | 'active' | 'offline' | 'warning';

export interface HealthSummary {
  tone: HealthTone;
  title: string;
  /** El pulso solo late mientras sincroniza. */
  pulsing: boolean;
}

/**
 * Resumen de salud de la vista a partir del estado del motor y de los recuentos por fichero.
 * `detail` es el último detalle del registro, para acompañar al error global.
 */
export function healthSummary(counts: SyncCounts, status: SyncStatus, detail?: string): HealthSummary {
  if (status === 'offline') return { tone: 'offline', title: t('Sin conexión con el servidor'), pulsing: false };
  if (status === 'error') {
    return {
      tone: 'warning',
      title:
        detail !== undefined && detail !== ''
          ? t('Error de sincronización · {detail}', { detail })
          : t('Error de sincronización'),
      pulsing: false,
    };
  }
  if (status === 'blocked') return { tone: 'warning', title: t('Borrados frenados'), pulsing: false };
  if (counts.failed > 0) {
    const title =
      counts.failed === 1
        ? t('1 fichero no se ha podido sincronizar')
        : t('{count} ficheros no se han podido sincronizar', { count: counts.failed });
    return { tone: 'warning', title, pulsing: false };
  }
  if (status === 'syncing') {
    return {
      tone: 'active',
      title:
        counts.pending === 1
          ? t('Sincronizando 1 fichero')
          : t('Sincronizando {count} ficheros', { count: counts.pending }),
      pulsing: true,
    };
  }
  if (counts.pending > 0) {
    return {
      tone: 'active',
      title:
        counts.pending === 1
          ? t('1 pendiente de subir')
          : t('{count} pendientes de subir', { count: counts.pending }),
      pulsing: false,
    };
  }
  return { tone: 'ok', title: t('Todo sincronizado'), pulsing: false };
}

/** Texto del tooltip de una tesela del mapa. */
export function fileTooltip(file: FileSyncState, now: number): string {
  const head = `${file.path} · ${kindWord(file.kind)}`;
  if (file.kind === 'failed') {
    const attempts =
      file.attempts !== undefined
        ? file.attempts === 1
          ? t(' · 1 intento')
          : t(' · {count} intentos', { count: file.attempts })
        : '';
    return `${head} · ${file.detail ?? t('Fallo al sincronizar')}${attempts}`;
  }
  if (file.kind === 'excluded') return `${head} · ${file.detail ?? t('Excluido')}`;
  if (file.syncedAt !== undefined) {
    return t('{head} · {relative} (versión {version})', {
      head,
      relative: formatRelative(file.syncedAt, now),
      version: file.version,
    });
  }
  return t('{head} · sin sincronizar', { head });
}

/** ¿La tesela debe brillar por haberse sincronizado hace menos de `RECENT_MS`? */
export function isRecent(file: FileSyncState, now: number): boolean {
  return file.kind === 'synced' && file.syncedAt !== undefined && now - file.syncedAt < RECENT_MS;
}

function two(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
