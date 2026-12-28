// Estado de sincronización que se pinta en escritorio y móvil.
import { Icon } from '../components/Icon.tsx';
import type { IconName } from '../components/Icon.tsx';
import type { SyncSummary } from './AppState.ts';
import { syncPercent } from './sync-progress.ts';
import { formatRelative } from './views/sync/sync-model.ts';
import { t } from '../i18n/index.ts';

export { syncPercent } from './sync-progress.ts';

const SYNC_ICON_SIZE = 15;

export type SyncTone = 'success' | 'active' | 'muted' | 'warning';

export interface SyncIndicator {
  icon: IconName;
  tone: SyncTone;
  label: string;
}

// Estado que se pinta, por orden de prioridad. Sin servidor
// vinculado el vault vive solo en este equipo, y también se dice.
export function syncIndicator(sync: SyncSummary, conflicts: number, linked: boolean): SyncIndicator {
  if (conflicts > 0) {
    return {
      icon: 'triangle-alert',
      tone: 'warning',
      label: conflicts === 1 ? t('Conflicto en 1 nota') : t('Conflicto en {count} notas', { count: conflicts }),
    };
  }
  if (!linked) return { icon: 'hard-drive', tone: 'muted', label: t('Solo en este equipo') };
  if (sync.blocked.length > 0) {
    return {
      icon: 'triangle-alert',
      tone: 'warning',
      label: t('Borrados frenados ({count})', { count: sync.blocked.length }),
    };
  }
  if (sync.status === 'syncing') {
    if (sync.progress !== null && sync.progress.total > 0) {
      return {
        icon: 'refresh-cw',
        tone: 'active',
        label: t('Sincronizando {percent} %', { percent: syncPercent(sync.progress) }),
      };
    }
    return {
      icon: 'refresh-cw',
      tone: 'active',
      label: t('Sincronizando… {count}', { count: sync.pending }),
    };
  }
  if (sync.status === 'offline' || sync.status === 'error') {
    return {
      icon: 'cloud-off',
      tone: 'muted',
      label: t('Sin conexión · {count} cambios pendientes', { count: sync.pending }),
    };
  }
  if (sync.failed > 0) {
    // Ciclo correcto con fallos por fichero.
    return {
      icon: 'triangle-alert',
      tone: 'warning',
      label: t('Sincronizado · {count} con error', { count: sync.failed }),
    };
  }
  return { icon: 'cloud-check', tone: 'success', label: t('Sincronizado') };
}

/** Texto del `title` del botón: última comprobación en tiempo relativo. */
export function syncIndicatorTitle(lastCycleAt: number | null, now: number): string {
  if (lastCycleAt === null) return t('Última comprobación: todavía sin ciclos');
  return t('Última comprobación: {relative}', { relative: formatRelative(lastCycleAt, now) });
}

export function SyncIcon(p: { state: SyncIndicator }) {
  return <Icon name={p.state.icon} size={SYNC_ICON_SIZE} className={`sync-icon is-${p.state.tone}`} />;
}
