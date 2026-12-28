// Cabecera de la vista principal.
import { useEffect, useState } from 'react';
import { zonedParts, zonedToUtc } from '@memento/core';
import type { SyncStatus } from '@memento/core';
import { Button, Icon, IconButton, WindowControls } from '../components/index.ts';
import { dayTitle, monthTitle, viewRange, weekTitle, type ViewKind } from '../layout/index.ts';
import { msg, t } from '../i18n/index.ts';

const MONTHS = [
  msg('enero'), msg('febrero'), msg('marzo'), msg('abril'), msg('mayo'), msg('junio'),
  msg('julio'), msg('agosto'), msg('septiembre'), msg('octubre'), msg('noviembre'), msg('diciembre'),
];

export interface HeaderProps {
  view: ViewKind;
  anchor: number;
  now: number;
  tz: string;
  sync: SyncStatus;
  pendingCount: number;
  onView(v: ViewKind): void;
  onStep(delta: number): void;
  onToday(): void;
  onJump(anchor: number): void; // desplegable mes/año
  onSearch(): void;
  onSync(): void;
  onNew(): void;
  onToggleSidebar(): void;
  onWindow(a: 'minimize' | 'maximize' | 'close'): void;
  sidebarHidden: boolean; // la columna está oculta
  maximized: boolean; // estado de la ventana
}

/** Título del periodo visible. */
export function periodTitle(view: ViewKind, anchor: number, tz: string): string {
  switch (view) {
    case 'month':
      return monthTitle(anchor, tz);
    case 'week':
      return weekTitle(anchor, tz);
    case 'day':
      return dayTitle(anchor, tz);
    case 'agenda':
      return t('Agenda');
  }
}

/** ¿El periodo visible ya contiene el instante `now`? */
export function containsNow(view: ViewKind, anchor: number, now: number, tz: string): boolean {
  const range = viewRange(view, anchor, tz);
  return now >= range.start && now < range.end;
}

const VIEW_LABELS: Array<{ kind: ViewKind; label: string; shortcut: string }> = [
  { kind: 'month', label: msg('Mes'), shortcut: '1' },
  { kind: 'week', label: msg('Semana'), shortcut: '2' },
  { kind: 'day', label: msg('Día'), shortcut: '3' },
  { kind: 'agenda', label: msg('Agenda'), shortcut: '4' },
];

function SyncButton(p: { sync: SyncStatus; pendingCount: number; onSync(): void }) {
  const { state, errors } = p.sync;
  const authError = errors.some((error) => error.kind === 'auth');
  const conflict = p.sync.conflicts.length > 0;
  const icon = authError
    ? 'octagon-alert'
    : state === 'syncing'
      ? 'refresh-cw'
      : state === 'offline'
        ? 'cloud-off'
        : state === 'error' || conflict
          ? 'triangle-alert'
          : 'cloud-check';
  const tone = authError ? 'error' : state === 'syncing' ? 'accent' : state === 'error' || conflict ? 'warning' : state === 'offline' ? 'muted' : 'success';
  const status = authError
    ? t('Credenciales rechazadas')
    : state === 'syncing'
      ? t('Sincronizando')
      : state === 'offline'
        ? p.pendingCount > 0
          ? (p.pendingCount === 1
              ? t('Sin conexión · 1 pendiente')
              : t('Sin conexión · {count} pendientes', { count: p.pendingCount }))
          : t('Sin conexión')
        : state === 'error' || conflict
          ? t('Error de sincronización')
          : t('Sincronizado');
  const label = t('{status}. Sincronizar ahora (F5)', { status });
  return (
    <>
      <button
        type="button"
        className={`icon-btn icon-btn-md sync-btn tone-${tone}`}
        aria-label={label}
        title={label}
        onClick={() => p.onSync()}
      >
        <Icon name={icon} size={18} />
      </button>
      <span className="sr-only" role="status" aria-live={authError || conflict ? 'assertive' : 'polite'}>
        {status}
      </span>
    </>
  );
}

export function Header(p: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const anchorParts = zonedParts(p.anchor, p.tz);
  const [pickerYear, setPickerYear] = useState(anchorParts.year);

  useEffect(() => setPickerYear(anchorParts.year), [anchorParts.year]);

  const title = periodTitle(p.view, p.anchor, p.tz);

  const monthPart = p.view === 'month' ? title.slice(0, title.lastIndexOf(' ')) : null;
  const yearPart = p.view === 'month' ? title.slice(title.lastIndexOf(' ') + 1) : null;

  const pick = (month: number) => {
    p.onJump(zonedToUtc({ year: pickerYear, month, day: 1 }, p.tz));
    setMenuOpen(false);
  };

  return (
    <header className="header">
      {p.sidebarHidden ? (
        <IconButton icon="panel-left" label={t('Mostrar calendarios')} shortcut={t('Ctrl+Mayús+L')} onClick={() => p.onToggleSidebar()} />
      ) : null}
      <div className="header-period-wrap">
        <button
          type="button"
          id="period-title"
          className="header-period"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-label={t('{period}. Elegir mes y año', {
            period: p.view === 'month'
              ? t('{month} de {year}', { month: monthPart ?? '', year: yearPart ?? '' })
              : title,
          })}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {monthPart !== null ? (
            <span className="header-period-title">
              <b>{monthPart}</b> <span className="header-period-year">{yearPart}</span>
            </span>
          ) : (
            <span className="header-period-title">{title}</span>
          )}
          <Icon name="chevron-down" size={14} className="header-period-chevron" />
        </button>
        {menuOpen ? (
          <div className="month-year-popover" role="dialog" aria-label={t('Elegir mes y año')}>
            <div className="month-year-nav">
              <IconButton icon="chevron-left" size="sm" label={t('Año anterior')} onClick={() => setPickerYear((y) => y - 1)} />
              <span className="month-year-value">{pickerYear}</span>
              <IconButton icon="chevron-right" size="sm" label={t('Año siguiente')} onClick={() => setPickerYear((y) => y + 1)} />
            </div>
            <div className="month-year-grid">
              {MONTHS.map((name, index) => (
                <button
                  key={name}
                  type="button"
                  className={`month-year-month${pickerYear === anchorParts.year && index + 1 === anchorParts.month ? ' is-current' : ''}`}
                  onClick={() => pick(index + 1)}
                >
                  {t(name)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="header-nav">
        <IconButton icon="chevron-left" label={t('Anterior')} shortcut={t('Re Pág')} onClick={() => p.onStep(-1)} />
        <Button variant="secondary" onClick={p.onToday}>
          {t('Hoy')}
        </Button>
        <IconButton icon="chevron-right" label={t('Siguiente')} shortcut={t('Av Pág')} onClick={() => p.onStep(1)} />
      </div>
      <span className="header-spacer" />
      <div className="view-switch" role="radiogroup" aria-label={t('Vista')}>
        {VIEW_LABELS.map((item) => (
          <button
            key={item.kind}
            type="button"
            role="radio"
            aria-checked={p.view === item.kind}
            className={`view-switch-option${p.view === item.kind ? ' is-active' : ''}`}
            title={t('Vista {view} ({shortcut})', { view: t(item.label).toLowerCase(), shortcut: item.shortcut })}
            onClick={() => p.onView(item.kind)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>
      <span className="header-spacer" />
      <button type="button" className="header-search" aria-label={t('Buscar (Ctrl+K)')} onClick={() => p.onSearch()}>
        <Icon name="search" size={16} className="header-search-icon" />
        <span className="header-search-text">{t('Buscar')}</span>
        <span className="header-search-keys">
          <kbd>{
            'Ctrl' // sin traducir
          }</kbd>
          <kbd>K</kbd>
        </span>
      </button>
      <SyncButton sync={p.sync} pendingCount={p.pendingCount} onSync={p.onSync} />
      <span className="header-new" title={t('Nuevo evento (N o Ctrl+Intro)')}>
        <Button variant="primary" icon="plus" onClick={p.onNew}>
          {t('Nuevo')}
        </Button>
      </span>
      <WindowControls maximized={p.maximized} onAction={p.onWindow} />
    </header>
  );
}
