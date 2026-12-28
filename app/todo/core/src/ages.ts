// Edad de las tareas y piedras que ganan con el tiempo, sin efectos secundarios.

import type { TodoList } from './model.ts';

/** Días de antigüedad con los que se gana cada piedra. */
export const PEBBLE_DAYS = 21;
export const STONE_DAYS = 42;
export const ROCK_DAYS = 84;

/** Tipos de piedra según las semanas que lleva una tarea pendiente. */
export type Stone = 'pebble' | 'stone' | 'rock';

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Número de día UTC de una fecha `AAAA-MM-DD` válida, o `null` si no se puede leer. */
function dayNumber(date: string): number | null {
  const match = DATE_PATTERN.exec(date);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const parsed = new Date(ms);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(ms / DAY_MS);
}

/** Fecha local como `AAAA-MM-DD`. */
export function localDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Fecha apuntada para un texto. Solo claves propias: una tarea puede llamarse «constructor». */
export function sinceOf(since: Readonly<Record<string, string>>, text: string): string | undefined {
  return Object.hasOwn(since, text) ? since[text] : undefined;
}

/** Semanas completas entre dos fechas; 0 si alguna no se puede leer o el orden es inverso. */
export function weeksBetween(since: string, today: string): number {
  const sinceDay = dayNumber(since);
  const todayDay = dayNumber(today);
  if (sinceDay === null || todayDay === null) return 0;
  return Math.max(0, Math.floor((todayDay - sinceDay) / 7));
}

/**
 * Mapa nuevo de fechas: conserva la de los textos que siguen pendientes, pone `today` a los
 * nuevos y quita los que ya no están o están hechos. Fechas ilegibles o futuras cuentan como hoy.
 */
export function updateAges(
  since: Readonly<Record<string, string>>,
  lists: readonly TodoList[],
  today: string,
): Record<string, string> {
  const todayDay = dayNumber(today);
  const result: Record<string, string> = {};
  for (const list of lists) {
    for (const task of list.tasks) {
      if (task.done || Object.hasOwn(result, task.text)) continue;
      const existing = sinceOf(since, task.text);
      const existingDay = existing === undefined ? null : dayNumber(existing);
      const usable = existingDay !== null && (todayDay === null || existingDay <= todayDay);
      result[task.text] = usable && existing !== undefined ? existing : today;
    }
  }
  return result;
}

/** Piedra de una tarea que empezó en `since`: nada, china, piedra o roca a 21, 42 y 84 días. */
export function stoneFor(since: string, today: string): Stone | null {
  const sinceDay = dayNumber(since);
  const todayDay = dayNumber(today);
  if (sinceDay === null || todayDay === null) return null;
  const days = todayDay - sinceDay;
  if (days >= ROCK_DAYS) return 'rock';
  if (days >= STONE_DAYS) return 'stone';
  if (days >= PEBBLE_DAYS) return 'pebble';
  return null;
}
