// Activación de la primera app elegida en la bienvenida: se activa en cuanto
// termina de arrancar o se queda esperando a sus carpetas, salvo que el usuario ya haya pulsado otra app entretanto.

export interface FirstActivation {
  /** Apunta la app que se activará en cuanto termine de arrancar. */
  request(id: string): void;
  /** El usuario ya eligió app: no se pisa. */
  clear(): void;
  /** Tras un lanzamiento devuelve el id a activar, o null si aún no toca. */
  afterLaunch(id: string, state: string, activeId: string | null): string | null;
}

export function createFirstActivation(): FirstActivation {
  let pending: string | null = null;
  return {
    request(id) {
      pending = id;
    },
    clear() {
      pending = null;
    },
    afterLaunch(id, state, activeId) {
      if (pending === null || pending !== id) return null;
      if (activeId !== null) {
        pending = null;
        return null;
      }
      if (state === 'starting') return null;
      pending = null;
      return id;
    },
  };
}
