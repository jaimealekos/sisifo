// Utilidades de texto de la interfaz.

/** Texto de tarea o título de lista para los avisos, cortado a 40 caracteres (§4.13). */
export const UNDO_TEXT_MAX = 40;

export function truncate(text: string): string {
  return text.length <= UNDO_TEXT_MAX ? text : `${text.slice(0, UNDO_TEXT_MAX)}…`;
}
