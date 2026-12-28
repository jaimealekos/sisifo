// Barra de estado.
import { useShell } from '../AppState.ts';
import { SyncIcon, syncIndicator, syncIndicatorTitle } from '../sync-indicator.tsx';
import { locale, t } from '../../i18n/index.ts';

function formatNumber(value: number): string {
  return new Intl.NumberFormat(locale()).format(value);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return trimmed.split(/\s+/).length;
}

function SyncButton() {
  const shell = useShell();
  const conflicted = shell.conflicts.length > 0;
  const linked = shell.ref.remoteVaultId !== null;
  const state = syncIndicator(shell.sync, shell.conflicts.length, linked);
  return (
    <div className="status-sync-bar">
      <span aria-live={conflicted ? 'assertive' : 'polite'} className="sr-only">
        {t('Estado de sincronización: {label}', { label: state.label })}
      </span>
      <button
        type="button"
        className={`status-sync${state.tone === 'warning' ? ' is-warning' : ''}`}
        aria-label={t('Estado de sincronización: {label}', { label: state.label })}
        title={syncIndicatorTitle(shell.sync.lastCycleAt, Date.now())}
        onClick={() => {
          if (conflicted) shell.openConflict(shell.conflicts[0]!);
          else shell.openSyncView();
        }}
      >
        <SyncIcon state={state} />
        <span className="status-sync-label">{state.label}</span>
      </button>
    </div>
  );
}

export function StatusBar() {
  const shell = useShell();
  return (
    <>
      <SyncButton />
      <div className="status-bar">
        <span className="status-words">
          {t('{count} palabras', { count: formatNumber(countWords(shell.activeText)) })}
        </span>
        <span className="status-chars">
          {t('{count} caracteres', { count: formatNumber(shell.activeText.length) })}
        </span>
      </div>
    </>
  );
}
