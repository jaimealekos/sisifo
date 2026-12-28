// Cajón del explorador en el iPhone.
import { FileExplorer } from '../desktop/FileExplorer.tsx';
import { SearchPanel } from '../desktop/SearchPanel.tsx';
import { useShell } from '../AppState.ts';
import { SyncIcon, syncIndicator } from '../sync-indicator.tsx';
import { t } from '../../i18n/index.ts';

export function Drawer(p: { open: boolean; onClose: () => void }) {
  const shell = useShell();
  if (!p.open) return null;
  const sync = syncIndicator(shell.sync, shell.conflicts.length, shell.ref.remoteVaultId !== null);
  return (
    <div className="mobile-drawer-overlay" onClick={p.onClose}>
      <aside className="mobile-drawer" onClick={(event) => event.stopPropagation()}>
        <div className="sidebar-tabs" role="tablist" aria-label={t('Panel lateral')}>
          <button
            type="button"
            role="tab"
            aria-selected={shell.workspace.leftPanel === 'files'}
            className={`sidebar-tab${shell.workspace.leftPanel === 'files' ? ' is-active' : ''}`}
            onClick={() => shell.dispatch({ type: 'set-left-panel', panel: 'files' })}
          >
            {t('Explorador')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={shell.workspace.leftPanel === 'search'}
            className={`sidebar-tab${shell.workspace.leftPanel === 'search' ? ' is-active' : ''}`}
            onClick={() => shell.dispatch({ type: 'set-left-panel', panel: 'search' })}
          >
            {t('Buscar')}
          </button>
        </div>
        <div className="sidebar-body">
          {shell.workspace.leftPanel === 'files' ? <FileExplorer /> : <SearchPanel />}
        </div>
        <button
          type="button"
          className="mobile-drawer-sync"
          aria-label={t('Estado de sincronización: {label}', { label: sync.label })}
          onClick={() => {
            shell.openSyncView();
            p.onClose();
          }}
        >
          <SyncIcon state={sync} />
          <span>{sync.label}</span>
        </button>
      </aside>
    </div>
  );
}
