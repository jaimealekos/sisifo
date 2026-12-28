// Cabecera de salud de la vista «Sincronización».
import { Button } from '../../../components/index.ts';
import type { VaultRef } from '../../../platform.ts';
import { formatRelative, type HealthSummary, type SyncCounts } from './sync-model.ts';
import { t } from '../../../i18n/index.ts';

export function HealthHeader(p: {
  health: HealthSummary;
  counts: SyncCounts;
  vault: VaultRef;
  serverUrl: string;
  lastCycleAt: number | null;
  now: number;
  onSyncNow(): void;
  onRetryFailed(): void;
}) {
  const live = p.health.tone !== 'offline';
  const checked =
    p.lastCycleAt === null
      ? t('todavía sin comprobaciones')
      : t('última comprobación {relative}', { relative: formatRelative(p.lastCycleAt, p.now) });
  return (
    <header className="sync-health">
      <span
        className={`sync-pulse is-${p.health.tone}${p.health.pulsing ? ' is-pulsing' : ''}`}
        aria-hidden="true"
      />
      <div className="sync-health-text">
        <h1 className="sync-health-title">{p.health.title}</h1>
        <p className="sync-health-sub">
          {t('{server} · vault {vault} · {checked} · {live}', {
            server: serverLabel(p.serverUrl),
            vault: p.vault.name,
            checked,
            live: live ? t('conexión en vivo activa') : t('sin conexión en vivo, se comprueba cada minuto'),
          })}
        </p>
      </div>
      <div className="sync-health-actions">
        <Button variant="secondary" icon="refresh-cw" onClick={p.onSyncNow}>
          {t('Sincronizar ahora')}
        </Button>
        {p.counts.failed > 0 ? (
          <Button variant="primary" icon="rotate-ccw" onClick={p.onRetryFailed}>
            {t('Reintentar fallidos')}
          </Button>
        ) : null}
      </div>
    </header>
  );
}

function serverLabel(serverUrl: string): string {
  const trimmed = serverUrl.trim();
  if (trimmed === '') return t('sin servidor configurado');
  return trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}
