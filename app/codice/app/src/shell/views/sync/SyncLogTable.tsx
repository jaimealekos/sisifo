// Registro de sincronización: tabla densa y virtualizada sin dependencias
//.
import { useEffect, useRef, useState, type UIEvent } from 'react';
import type { SyncLogEntry } from '@codice/core';
import { Button } from '../../../components/index.ts';
import { actionLabel, directionMark, formatBytes, formatClock, LOG_FILTERS, type SyncLogFilter } from './sync-model.ts';
import { t } from '../../../i18n/index.ts';

const ROW_HEIGHT = 26;
const VIEWPORT_HEIGHT = 320;
const OVERSCAN = 5;
/** Clave estable de fila para conservar la posición al prepender entradas nuevas. */
function rowKey(entry: SyncLogEntry): string {
  return `${entry.at}-${entry.action}-${entry.path ?? ''}-${entry.to ?? ''}`;
}

export function SyncLogTable(p: {
  /** Entradas en orden de presentación: la más reciente primero. */
  entries: SyncLogEntry[];
  filter: SyncLogFilter;
  onFilter(filter: SyncLogFilter): void;
  query: string;
  onQuery(query: string): void;
  path: string | null;
  onClearPath(): void;
  now: number;
  onCopy(): void;
  onExport?: (() => void) | undefined;
}) {
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<string | null>(null);
  const total = p.entries.length;
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visible = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + OVERSCAN * 2;
  const rows = p.entries.slice(first, first + visible);

  // Al llegar entradas nuevas por delante, mantiene a la vista la fila que el usuario miraba.
  useEffect(() => {
    const element = scrollRef.current;
    const anchor = anchorRef.current;
    if (element !== null && anchor !== null && element.scrollTop > 0) {
      const index = p.entries.findIndex((entry) => rowKey(entry) === anchor);
      if (index > 0) element.scrollTop += index * ROW_HEIGHT;
    }
    const head = p.entries[0];
    anchorRef.current = head === undefined ? null : rowKey(head);
  }, [p.entries]);

  const onScroll = (event: UIEvent<HTMLDivElement>): void => setScrollTop(event.currentTarget.scrollTop);

  return (
    <section className="sync-log">
      <div className="sync-log-toolbar">
        <div className="sync-log-filters" role="group" aria-label={t('Filtrar registro')}>
          {LOG_FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`sync-log-filter${p.filter === option.id ? ' is-active' : ''}`}
              aria-pressed={p.filter === option.id}
              onClick={() => p.onFilter(option.id)}
            >
              {t(option.label)}
            </button>
          ))}
        </div>
        <input
          className="text-field-input sync-log-search"
          type="search"
          aria-label={t('Buscar por ruta')}
          placeholder={t('Buscar por ruta…')}
          value={p.query}
          onChange={(event) => p.onQuery(event.target.value)}
        />
        {p.path !== null ? (
          <button type="button" className="sync-log-path-filter" onClick={p.onClearPath}>
            {t('Fichero: {path} ✕', { path: p.path })}
          </button>
        ) : null}
        <Button variant="secondary" icon="copy" onClick={p.onCopy}>
          {t('Copiar registro')}
        </Button>
        {p.onExport !== undefined ? (
          <Button variant="secondary" icon="download" onClick={p.onExport}>
            {t('Exportar…')}
          </Button>
        ) : null}
      </div>

      <div className="sync-log-table" role="table" aria-label={t('Registro de sincronización')} aria-rowcount={total}>
        <div className="sync-log-head" role="row">
          <span role="columnheader">{t('Hora')}</span>
          <span role="columnheader" aria-label={t('Dirección')} />
          <span role="columnheader">{t('Acción')}</span>
          <span role="columnheader">{t('Ruta')}</span>
          <span role="columnheader">{t('Tamaño')}</span>
          <span role="columnheader">{t('Detalle')}</span>
        </div>

        <div
          className="sync-log-scroll"
          role="rowgroup"
          ref={scrollRef}
          style={{ height: VIEWPORT_HEIGHT }}
          onScroll={onScroll}
        >
          <div className="sync-log-canvas" style={{ height: total * ROW_HEIGHT }}>
            <div className="sync-log-window" style={{ transform: `translateY(${first * ROW_HEIGHT}px)` }}>
              {rows.map((entry, index) => (
                <LogRow key={`${first + index}-${rowKey(entry)}`} entry={entry} now={p.now} />
              ))}
            </div>
          </div>
        </div>
      </div>

      {total === 0 ? <p className="sync-log-empty">{t('No hay entradas que coincidan con el filtro.')}</p> : null}
    </section>
  );
}

function LogRow(p: { entry: SyncLogEntry; now: number }) {
  const entry = p.entry;
  const cycle = entry.action === 'cycle-start' || entry.action === 'cycle-end';
  const failed = entry.action === 'failed';
  return (
    <div className={`sync-log-row${cycle ? ' is-cycle' : ''}${failed ? ' is-failed' : ''}`} role="row">
      <span className="sync-log-time" role="cell">
        {formatClock(entry.at, p.now)}
      </span>
      <span className="sync-log-dir" role="cell" aria-label={t('Dirección')}>
        {directionMark(entry)}
      </span>
      <span className="sync-log-action" role="cell">
        {actionText(entry)}
      </span>
      <span className="sync-log-path" role="cell">
        {entry.path ?? ''}
      </span>
      <span className="sync-log-size" role="cell">
        {entry.bytes !== undefined ? formatBytes(entry.bytes) : ''}
      </span>
      <span className="sync-log-detail" role="cell">
        {entry.detail ?? ''}
      </span>
    </div>
  );
}

function actionText(entry: SyncLogEntry): string {
  if (entry.action === 'moved') {
    return entry.to !== undefined ? t('Movido a {path}', { path: entry.to }) : t('Movido');
  }
  if (entry.action === 'conflict') {
    return entry.to !== undefined ? t('Conflicto → copia {path}', { path: entry.to }) : t('Conflicto');
  }
  return actionLabel(entry.action);
}
