// Suscripción del rail al proceso principal: primero los oyentes y después pide el
// estado actual, para no perder el `sisifo:state` enviado antes de montarse React.

import type { RailState, RailTheme, SisifoBridge } from '../../src/suite-preload.ts';

export interface RailSessionHandlers {
  onState(state: RailState): void;
  onTheme(theme: RailTheme): void;
  onFocusRail(): void;
  onMaximized(maximized: boolean): void;
}

export function connectRail(
  bridge: Pick<SisifoBridge, 'onState' | 'onTheme' | 'onFocusRail' | 'onMaximized' | 'getState'>,
  handlers: RailSessionHandlers,
): () => void {
  const offState = bridge.onState(handlers.onState);
  const offTheme = bridge.onTheme(handlers.onTheme);
  const offFocus = bridge.onFocusRail(handlers.onFocusRail);
  const offMaximized = bridge.onMaximized(handlers.onMaximized);
  let active = true;
  void bridge
    .getState()
    .then((state) => {
      if (active) handlers.onState(state);
    })
    .catch((error: unknown) => console.error('No se pudo leer el estado de Sísifo:', error));
  return () => {
    active = false;
    offState();
    offTheme();
    offFocus();
    offMaximized();
  };
}
