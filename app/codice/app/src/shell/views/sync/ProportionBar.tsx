// Barra de proporción y leyenda-filtro del vault.
import type { FileSyncKind } from '@codice/core';
import { kindLabel, type SyncCounts } from './sync-model.ts';
import { t } from '../../../i18n/index.ts';

const KINDS: readonly FileSyncKind[] = ['synced', 'pending', 'failed', 'conflict', 'excluded'];

export function ProportionBar(p: {
  counts: SyncCounts;
  activeKind: FileSyncKind | null;
  onToggleKind(kind: FileSyncKind): void;
}) {
  return (
    <div className="sync-proportion-block">
      <div className="sync-proportion" role="img" aria-label={t('{count} ficheros en el vault', { count: p.counts.total })}>
        {KINDS.map((kind) =>
          p.counts[kind] > 0 ? (
            <span key={kind} className={`sync-seg is-${kind}`} style={{ flexGrow: p.counts[kind] }} />
          ) : null,
        )}
      </div>
      <div className="sync-legend">
        {KINDS.map((kind) =>
          p.counts[kind] > 0 ? (
            <button
              key={kind}
              type="button"
              className={`sync-legend-item is-${kind}${p.activeKind === kind ? ' is-active' : ''}`}
              aria-pressed={p.activeKind === kind}
              onClick={() => p.onToggleKind(kind)}
            >
              <span className={`sync-dot is-${kind}`} aria-hidden="true" />
              {p.counts[kind]} {kindLabel(kind, p.counts[kind])}
            </button>
          ) : null,
        )}
      </div>
    </div>
  );
}
