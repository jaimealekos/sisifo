// Selector de pestañas del iPhone.
import { useShell } from '../AppState.ts';
import { SYNC_VIEW_PATH, SYNC_VIEW_TITLE } from '../views/sync/sync-model.ts';
import { t } from '../../i18n/index.ts';

function title(path: string | null): string {
  if (path === null) return t('Nueva pestaña');
  if (path === SYNC_VIEW_PATH) return t(SYNC_VIEW_TITLE);
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

export function TabSwitcher(p: { onClose: () => void }) {
  const shell = useShell();
  const count = shell.workspace.tabs.length;
  return (
    <div className="tab-switcher">
      <header className="tab-switcher-header">
        <span className="tab-switcher-title">{t('{count} pestañas', { count })}</span>
        <button type="button" className="tab-switcher-done" onClick={p.onClose}>
          {t('Listo')}
        </button>
      </header>
      <div className="tab-switcher-grid">
        {shell.workspace.tabs.map((tab) => (
          <div
            key={tab.id}
            className={`tab-card${tab.id === shell.workspace.activeTabId ? ' is-active' : ''}`}
            onClick={() => {
              shell.dispatch({ type: 'activate', tabId: tab.id });
              p.onClose();
            }}
          >
            <div className="tab-card-header">
              <span className="tab-card-title">{title(tab.path)}</span>
              <button
                type="button"
                className="tab-card-close"
                aria-label={t('Cerrar {title}', { title: title(tab.path) })}
                onClick={(event) => {
                  event.stopPropagation();
                  shell.dispatch({ type: 'close', tabId: tab.id });
                }}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="tab-switcher-footer">
        <button
          type="button"
          className="tab-switcher-new"
          onClick={() => {
            shell.dispatch({ type: 'new-tab' });
            p.onClose();
          }}
        >
          {t('Pestaña nueva')}
        </button>
      </div>
    </div>
  );
}
