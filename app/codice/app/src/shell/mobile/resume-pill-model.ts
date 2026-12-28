// Lógica pura de la píldora de reanudación del iPhone.
// Sin React ni DOM: decide qué píldora toca según la sesión y las marcas que lleva el componente.

import type { SyncSummary } from '../hooks/useVaultSession.ts';
import { syncIndicator } from '../sync-indicator.tsx';
import { syncPercent } from '../sync-progress.ts';
import { t } from '../../i18n/index.ts';

/** Un ciclo normal solo saca la píldora si dura más que esto. */
export const PILL_SLOW_CYCLE_MS = 1500;
/** Cuánto se queda «Sincronizado» antes de desvanecerse. */
export const PILL_OK_MS = 2500;
/** Desvanecido de salida de «Sincronizado». */
export const PILL_FADE_MS = 300;

export type ResumePillKind = 'resuming' | 'syncing' | 'synced' | 'offline' | 'warning';

export interface ResumePillState {
  kind: ResumePillKind;
  label: string;
  /** Porcentaje 0..100; solo tiene sentido en `syncing`. */
  percent: number;
  /** Un toque la descarta en lugar de abrir la sincronización. */
  dismissible: boolean;
}

export interface ResumePillInput {
  linked: boolean;
  sync: SyncSummary;
  conflicts: number;
  /** Reanudación en curso (arranque o vuelta a primer plano) aún sin asentar. */
  resuming: boolean;
  /** El ciclo en curso ya dura más de `PILL_SLOW_CYCLE_MS`. */
  slow: boolean;
  /** Hay un «Sincronizado» vigente que aún no ha caducado. */
  ok: boolean;
}

function resumingState(): ResumePillState {
  return { kind: 'resuming', label: t('Poniéndose al día…'), percent: 0, dismissible: false };
}

function syncedState(): ResumePillState {
  return { kind: 'synced', label: t('Sincronizado'), percent: 100, dismissible: false };
}

function offlineState(): ResumePillState {
  return {
    kind: 'offline',
    label: t('Sin conexión · lo editado se guarda aquí'),
    percent: 0,
    dismissible: true,
  };
}

function warning(label: string): ResumePillState {
  return { kind: 'warning', label, percent: 0, dismissible: false };
}

/**
 * Píldora que corresponde al estado actual, o `null` si no toca ninguna.
 * El conflicto y los estados que se quedan mandan; la reanudación y el ciclo lento
 * son los que hacen salir la píldora durante un ciclo normal.
 */
export function resumePillState(input: ResumePillInput): ResumePillState | null {
  const { linked, sync, conflicts, resuming, slow, ok } = input;
  if (!linked) return null;

  if (conflicts > 0) return warning(syncIndicator(sync, conflicts, linked).label);
  if (sync.status === 'offline') return offlineState();
  if (sync.status === 'error' || sync.status === 'blocked') return warning(syncIndicator(sync, conflicts, linked).label);

  if (sync.status === 'syncing') {
    // Fuera de una reanudación solo sale si el ciclo ya se considera lento.
    if (!resuming && !slow) return null;
    if (sync.progress !== null && sync.progress.total > 0) {
      const percent = syncPercent(sync.progress);
      return { kind: 'syncing', label: t('Sincronizando {percent} %', { percent }), percent, dismissible: false };
    }
    return resumingState();
  }

  if (ok) return syncedState();
  if (resuming) return resumingState();
  return null;
}
