// Ejecución segura de promesas de fondo: nunca se silencia un fallo.

import type { NoticeKind } from '../../components/index.ts';

/** Espera `promise`; si falla, lo registra con la pila y avisa al usuario. */
export function runSafely(
  promise: Promise<unknown>,
  message: string,
  notify: (message: string, kind?: NoticeKind) => void,
): void {
  void promise.catch((error: unknown) => {
    console.error(message, error);
    const detail = error instanceof Error ? error.message : String(error);
    notify(`${message}: ${detail}`, 'error');
  });
}
