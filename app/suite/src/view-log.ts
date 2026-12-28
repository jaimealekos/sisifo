// Traduce los fallos de las vistas (rail y apps) a términos del registro. Lógica pura,
// sin Electron, para poder probarla sin arrancar ventanas.

export type ViewRole = 'rail' | 'app';

/** Etiqueta legible de la vista para las líneas de sisifo.log. */
export function viewLabel(role: ViewRole, id: string): string {
  return role === 'rail' ? 'vista del rail' : `vista de «${id}»`; // sin traducir
}

/** Niveles de `console-message` que merecen registrarse (API nueva y antigua). */
export function isErrorConsoleLevel(level: unknown): boolean {
  return level === 'error' || level === 3;
}

/**
 * Un `did-fail-load` importa si es del frame principal y no es un aborto de navegación:
 * -3 es `ERR_ABORTED`, que ocurre en cargas normales canceladas y solo haría ruido.
 */
export function isRelevantLoadFailure(errorCode: number, isMainFrame: boolean): boolean {
  return isMainFrame && errorCode !== -3;
}
