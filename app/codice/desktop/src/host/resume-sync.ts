// Sincronización al reanudar en escritorio: resume/unlock-screen siempre y focus con un
// mínimo entre llamadas. No importa `electron`: recibe las sesiones y el reloj, y devuelve
// los manejadores.

/** Mínimo entre sincronizaciones disparadas por el foco de la ventana principal, en ms. */
export const FOCUS_SYNC_MIN_MS = 10000;

/** Lo único que este módulo necesita de una sesión: sincronizar ya. */
export interface SyncableSession {
  /** false si el vault no está vinculado (sin motor): entonces no se llama a `syncNow`. */
  linked?: boolean;
  syncNow(): Promise<unknown>;
}

export interface ResumeSyncHandlers {
  /** Siempre sincroniza todas las sesiones abiertas. */
  onResume(): void;
  /** Siempre sincroniza todas las sesiones abiertas. */
  onUnlockScreen(): void;
  /** Sincroniza todas las sesiones, como mucho una vez cada FOCUS_SYNC_MIN_MS. */
  onFocus(): void;
}

/**
 * Devuelve los manejadores de reanudación. `readSessions` se consulta en cada llamada, así
 * que refleja los vaults abiertos o cerrados después de crearlos. `now` es inyectable para
 * las pruebas.
 */
export function createResumeSync(
  readSessions: () => Iterable<SyncableSession>,
  now: () => number = Date.now,
): ResumeSyncHandlers {
  let lastFocusSyncMs: number | null = null;

  const syncAll = (): void => {
    for (const session of readSessions()) {
      // Sin motor no hay nada que sincronizar y `syncNow` lanzaría un aviso en cada foco.
      if (session.linked === false) continue;
      void session.syncNow().catch((error) => {
        console.warn('No se pudo sincronizar tras reanudar el equipo:', error);
      });
    }
  };

  return {
    onResume: syncAll,
    onUnlockScreen: syncAll,
    onFocus: () => {
      const current = now();
      if (lastFocusSyncMs !== null && current - lastFocusSyncMs < FOCUS_SYNC_MIN_MS) return;
      lastFocusSyncMs = current;
      syncAll();
    },
  };
}
