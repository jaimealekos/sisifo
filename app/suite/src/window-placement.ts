// Colocación de la ventana al arrancar: la posición guardada solo vale si la barra de título
// cae en alguna pantalla; si no (monitor desconectado, resolución cambiada), se centra.

import type { SuiteWindowState } from './settings.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Alto de la franja superior de la ventana que hace de barra de título (se arrastra con ella). */
export const TITLE_STRIP_HEIGHT = 32;

/** Ancho mínimo de esa franja que debe verse en una pantalla para poder agarrar la ventana. */
export const MIN_VISIBLE_WIDTH = 120;

function overlap(start1: number, length1: number, start2: number, length2: number): number {
  return Math.min(start1 + length1, start2 + length2) - Math.max(start1, start2);
}

/** true si la barra de título de `bounds` se ve lo bastante en alguna área de trabajo. */
export function isReachable(bounds: Rect, workAreas: readonly Rect[]): boolean {
  return workAreas.some(
    (area) =>
      overlap(bounds.x, bounds.width, area.x, area.width) >= MIN_VISIBLE_WIDTH &&
      overlap(bounds.y, TITLE_STRIP_HEIGHT, area.y, area.height) >= TITLE_STRIP_HEIGHT,
  );
}

/**
 * Devuelve el estado con el que abrir la ventana. Posición guardada y alcanzable: igual.
 * Sin posición o inalcanzable: centrada en `primary`, con el tamaño recortado a esa área.
 * El estado maximizado se conserva: maximiza en la pantalla donde queda la ventana.
 */
export function placeWindow(state: SuiteWindowState, workAreas: readonly Rect[], primary: Rect): SuiteWindowState {
  if (state.x !== undefined && state.y !== undefined) {
    const saved = { x: state.x, y: state.y, width: state.width, height: state.height };
    if (isReachable(saved, workAreas)) return state;
  }
  const width = Math.min(state.width, primary.width);
  const height = Math.min(state.height, primary.height);
  return {
    x: primary.x + Math.round((primary.width - width) / 2),
    y: primary.y + Math.round((primary.height - height) / 2),
    width,
    height,
    maximized: state.maximized,
  };
}
