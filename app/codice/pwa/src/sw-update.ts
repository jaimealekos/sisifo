// Detección de versiones nuevas del service worker de la PWA.
// La decisión es pura para poder probarla sin navegador.

/** Mensaje que la página envía al service worker en espera para que tome el control. */
export const SKIP_WAITING_MESSAGE = { type: 'SKIP_WAITING' } as const;

/** Estado observable de una actualización del service worker. */
export interface SwUpdateState {
  /** `registration.waiting` al abrir la app: hay una versión instalada esperando. */
  waiting: boolean;
  /** El service worker nuevo pasó a `installed` (evento `updatefound`). */
  installed: boolean;
  /** `navigator.serviceWorker.controller` no es null: ya había una versión en control. */
  hasController: boolean;
}

/**
 * true si hay una versión nueva esperando y hay que avisar al usuario.
 * Sin controlador previo la instalación es la primera: no hay nada que actualizar.
 */
export function isUpdateAvailable(state: SwUpdateState): boolean {
  return state.hasController && (state.waiting || state.installed);
}
