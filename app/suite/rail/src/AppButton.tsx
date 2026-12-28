// Botón de una app del rail (diseño §2.4–2.7): icono, indicador de activa, insignia de estado,
// nombre accesible con «Alt+n» y detalle del estado.

import { Icon } from '@suite/ui';
import type { RailAppState } from '../../src/suite-preload.ts';
import { t } from './i18n/index.ts';

/** Insignia que se pinta: la app bloqueada manda sobre el estado que declara la app. */
export type BadgeKind = 'none' | 'pending' | 'conflict' | 'error' | 'locked';

export interface AppButtonProps {
  app: RailAppState;
  active: boolean;
  shortcut: string;
  tabIndex: number;
  onActivate: (id: string) => void;
}

/** Prioridad bloqueada > error > conflicto > pendientes (diseño §2.6). */
export function resolveBadge(app: RailAppState): BadgeKind {
  if (app.locked) return 'locked';
  return app.status.badge;
}

/** Segunda línea del tooltip y del anuncio de la región «aria-live»; '' si no hay estado. */
export function appStatusText(app: RailAppState): string {
  if (app.locked) return t('Abierta como app independiente');
  if (app.status.badge === 'error') return t('Error: {detail}', { detail: app.status.detail });
  if (app.status.badge === 'none') return '';
  return app.status.detail;
}

/** Cifra de pendientes a partir del detalle; null si no hay número. */
function pendingCount(detail: string): number | null {
  const match = /\d+/.exec(detail);
  return match === null ? null : Number(match[0]);
}

function Badge({ kind, detail }: { kind: BadgeKind; detail: string }) {
  if (kind === 'none') return null;
  if (kind === 'pending') {
    const count = pendingCount(detail);
    // Pendientes sin cifra no llevan insignia (diseño §2.6).
    if (count === null) return null;
    return (
      <span className="app-badge app-badge-pending" aria-hidden="true">
        {count > 99 ? '99+' : String(count)}
      </span>
    );
  }
  if (kind === 'conflict') {
    return (
      <span className="app-badge app-badge-conflict" aria-hidden="true">
        !
      </span>
    );
  }
  return (
    <span className={`app-badge app-badge-${kind}`} aria-hidden="true">
      <Icon name={kind === 'error' ? 'x' : 'lock'} size={10} strokeWidth={kind === 'error' ? 3 : 2.5} />
    </span>
  );
}

export function AppButton({ app, active, shortcut, tabIndex, onActivate }: AppButtonProps) {
  const status = appStatusText(app);
  const label = `${app.name} (${shortcut})`;
  const title = status === '' ? label : `${label}\n${status}`;
  const ariaLabel = status === '' ? label : `${label}, ${status.charAt(0).toLowerCase()}${status.slice(1)}`;
  const starting = app.starting;
  return (
    <button
      type="button"
      data-app-id={app.id}
      className={`app-btn${active ? ' is-active' : ''}${starting ? ' is-starting' : ''}`}
      aria-current={active ? 'page' : undefined}
      aria-busy={starting ? true : undefined}
      aria-label={ariaLabel}
      title={title}
      tabIndex={tabIndex}
      onClick={() => onActivate(app.id)}
    >
      <Icon name={app.icon} size={22} strokeWidth={2} className="app-btn-icon" />
      {active ? <span className="app-indicator" aria-hidden="true" /> : null}
      <Badge kind={resolveBadge(app)} detail={app.status.detail} />
    </button>
  );
}
