// Barra lateral izquierda.
import { Icon, IconButton } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { FileExplorer } from './FileExplorer.tsx';
import { SearchPanel } from './SearchPanel.tsx';
import { t } from '../../i18n/index.ts';

export function LeftSidebar() {
  const shell = useShell();
  if (!shell.workspace.leftOpen) return null;
  return (
    <aside className="left-sidebar">
      <div className="sidebar-tabs" role="tablist" aria-label={t('Panel lateral')}>
        <button
          type="button"
          role="tab"
          aria-selected={shell.workspace.leftPanel === 'files'}
          aria-label={t('Explorador de archivos')}
          title={t('Explorador de archivos')}
          className={`sidebar-tab${shell.workspace.leftPanel === 'files' ? ' is-active' : ''}`}
          onClick={() => shell.dispatch({ type: 'set-left-panel', panel: 'files' })}
        >
          <Icon name="folder" size={16} />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={shell.workspace.leftPanel === 'search'}
          aria-label={t('Buscar (Ctrl+Mayús+F)')}
          title={t('Buscar (Ctrl+Mayús+F)')}
          className={`sidebar-tab${shell.workspace.leftPanel === 'search' ? ' is-active' : ''}`}
          onClick={() => shell.dispatch({ type: 'set-left-panel', panel: 'search' })}
        >
          <Icon name="search" size={16} />
        </button>
      </div>
      <div className="sidebar-body">
        {shell.workspace.leftPanel === 'files' ? <FileExplorer /> : <SearchPanel />}
      </div>
      <div className="vault-bar">
        <button
          type="button"
          className="vault-button"
          onClick={(event) => shell.openVaultMenu(event.currentTarget)}
        >
          <Icon name="chevrons-up-down" size={14} />
          <span className="vault-name">{shell.ref.name}</span>
        </button>
        <IconButton icon="circle-question-mark" label={t('Ayuda')} onClick={() => shell.notify(t('Ayuda de Codice'), 'info')} />
        <IconButton icon="settings" label={t('Ajustes (Ctrl+,)')} onClick={() => shell.openSettings('appearance')} />
      </div>
    </aside>
  );
}
