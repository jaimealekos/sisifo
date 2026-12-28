// Cálculo y avance del porcentaje del ciclo en curso.
// Puro: sin React ni DOM, para poder usarlo desde la interfaz y desde la píldora móvil.

export interface SyncProgress {
  done: number;
  total: number;
}

/** Porcentaje entero del ciclo en curso; 0 si aún no se conoce el total. */
export function syncPercent(progress: SyncProgress): number {
  return progress.total === 0 ? 0 : Math.floor((progress.done * 100) / progress.total);
}

/**
 * Siguiente progreso sin permitir que el porcentaje mostrado retroceda durante el ciclo.
 * Si una ronda nueva descubre más trabajo (`total` crece), se conserva el máximo ya mostrado
 * hasta que el avance lo vuelva a superar.
 */
export function advanceProgress(current: SyncProgress | null, next: SyncProgress): SyncProgress {
  if (current === null) return next;
  return syncPercent(next) < syncPercent(current) ? current : next;
}
