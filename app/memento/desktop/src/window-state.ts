// Estado de la ventana: encaje en las pantallas conectadas.
// La parte pura (`fitWindow`) no importa Electron y se prueba con Node; leer y escribir
// `settings.json` es cosa del anfitrión y del `Host` (su `SettingsStore`).

import type { MementoWindow } from './host/settings-store.ts';

/** Tamaño mínimo de la ventana; por debajo, se eleva. */
export const MIN_WIDTH = 720;
export const MIN_HEIGHT = 480;
/** Trozo mínimo de ventana que debe quedar visible en una pantalla, en px. */
export const MIN_VISIBLE = 64;

/** Rectángulo de una pantalla, tal y como lo entrega `screen.getAllDisplays()`. */
export interface DisplayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ventana ya colocada en coordenadas concretas (nunca x/y nulos). */
export type PlacedWindow = MementoWindow & { x: number; y: number };

function clampSize(state: MementoWindow, bounds: DisplayBounds): MementoWindow {
  return {
    ...state,
    width: Math.min(bounds.width, Math.max(MIN_WIDTH, Math.round(state.width))),
    height: Math.min(bounds.height, Math.max(MIN_HEIGHT, Math.round(state.height))),
  };
}

/** Queda al menos `MIN_VISIBLE` px de ancho y de alto de la ventana dentro de la pantalla. */
function visibleEnough(state: MementoWindow, display: DisplayBounds): boolean {
  if (state.x === null || state.y === null) return false;
  const visibleWidth = Math.min(state.x + state.width, display.x + display.width) - Math.max(state.x, display.x);
  const visibleHeight = Math.min(state.y + state.height, display.y + display.height) - Math.max(state.y, display.y);
  return visibleWidth >= MIN_VISIBLE && visibleHeight >= MIN_VISIBLE;
}

function centered(state: MementoWindow, primary: DisplayBounds): PlacedWindow {
  return {
    ...state,
    x: Math.max(primary.x, primary.x + Math.round((primary.width - state.width) / 2)),
    y: Math.max(primary.y, primary.y + Math.round((primary.height - state.height) / 2)),
  };
}

/**
 * Ajusta el estado guardado: tamaño entre el mínimo y el área de trabajo y, si la posición
 * no deja un trozo visible en ninguna pantalla, centra en la principal.
 */
export function fitWindow(
  state: MementoWindow,
  displays: readonly DisplayBounds[],
  primary: DisplayBounds,
): PlacedWindow {
  const found = displays.find((display) => visibleEnough(state, display));
  if (found !== undefined) {
    const sized = clampSize(state, found);
    if (sized.x !== null && sized.y !== null && visibleEnough(sized, found)) {
      return { ...sized, x: sized.x, y: sized.y };
    }
  }
  return centered(clampSize(state, primary), primary);
}
