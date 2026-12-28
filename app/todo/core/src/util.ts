// Ayudantes internos compartidos por format, list y lists. No es interfaz pública.

/** Prefijo de urgencia del formato `tareas.md`. */
const URGENT_PREFIX = '! ';

/** Sustituye saltos de línea y tabuladores por un espacio, colapsa espacios y recorta. */
export function cleanText(text: string): string {
  return text.replace(/[\r\n\t]/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/** Separa el prefijo de urgencia `! ` del principio del texto ya limpio. */
export function splitUrgent(text: string): { text: string; urgent: boolean } {
  if (text.startsWith(URGENT_PREFIX)) {
    return { text: cleanText(text.slice(URGENT_PREFIX.length)), urgent: true };
  }
  return { text, urgent: false };
}

/** Copia superficial de un array. */
export const copy = <T>(items: readonly T[]): T[] => [...items];

/** Recorta al rango, tratando NaN como 0. */
export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(Number.isNaN(value) ? 0 : value, max));
