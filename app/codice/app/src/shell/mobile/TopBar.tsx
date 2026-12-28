// Barra superior del iPhone.
import { IconButton } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { SyncIcon, syncIndicator, syncIndicatorTitle } from '../sync-indicator.tsx';
import { SYNC_VIEW_PATH, SYNC_VIEW_TITLE } from '../views/sync/sync-model.ts';
import { t } from '../../i18n/index.ts';

export function TopBar(p: { onOpenDrawer: () => void; onActions: () => void }) {
  const shell = useShell();
  const tab = shell.activeTab;
  const mode = tab?.mode ?? 'edit';
  const sync = syncIndicator(shell.sync, shell.conflicts.length, shell.ref.remoteVaultId !== null);
  const title =
    tab?.path === SYNC_VIEW_PATH
      ? t(SYNC_VIEW_TITLE)
      : tab?.path?.slice(tab.path.lastIndexOf('/') + 1).replace(/\.md$/i, '') ?? 'Codice';
  return (
    <header className="mobile-top-bar">
      <IconButton icon="panel-left" label={t('Abrir explorador')} onClick={p.onOpenDrawer} />
      <span className="mobile-title">{title}</span>
      <button
        type="button"
        className="mobile-sync"
        aria-label={t('Estado de sincronización: {label}', { label: sync.label })}
        title={syncIndicatorTitle(shell.sync.lastCycleAt, Date.now())}
        onClick={() => {
          if (shell.conflicts.length > 0) shell.openConflict(shell.conflicts[0]!);
          else shell.openSyncView();
        }}
      >
        <SyncIcon state={sync} />
      </button>
      <IconButton
        icon={mode === 'edit' ? 'book-open' : 'pencil'}
        label={mode === 'edit' ? t('Cambiar a lectura') : t('Cambiar a edición')}
        onClick={() => {
          if (tab !== null) shell.dispatch({ type: 'set-mode', tabId: tab.id, mode: mode === 'edit' ? 'read' : 'edit' });
        }}
      />
      <IconButton icon="ellipsis" label={t('Más opciones')} onClick={p.onActions} />
    </header>
  );
}
