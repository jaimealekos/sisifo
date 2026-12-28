// Transición de la pantalla 3 durante un take-over (diseño §3.3). Puro y sin temporizadores:
// el estado real lo manda el proceso principal por `sisifo:state`; aquí solo se interpreta.

import type { RailAppState } from '../../src/suite-preload.ts';
import type { LockedStatus } from './LockedScreen.tsx';

export interface TakeOverState {
  id: string;
  status: LockedStatus;
  error: string | null;
}

/**
 * Siguiente estado de la pantalla 3 para `app`. Devuelve el mismo objeto si no cambia.
 * `closing` es local: se mantiene hasta que el proceso principal confirme `starting` o error,
 * de modo que el error de un intento anterior no reaparezca al pulsar «Reintentar».
 */
export function nextTakeOver(current: TakeOverState | null, app: RailAppState | undefined): TakeOverState | null {
  if (current === null) return null;
  if (app === undefined) return null;
  if (app.starting) {
    return current.status === 'opening' ? current : { ...current, status: 'opening', error: null };
  }
  if (app.error !== undefined && app.error !== '' && current.status !== 'closing') {
    return current.status === 'error' && current.error === app.error
      ? current
      : { ...current, status: 'error', error: app.error };
  }
  if (!app.locked && current.status !== 'error' && current.status !== 'closing') return null;
  return current;
}
