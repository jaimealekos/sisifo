// Barra inferior del iPhone.
import { Icon } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { t } from '../../i18n/index.ts';

export function BottomBar(p: { onOpenTabs: () => void; onActions: () => void }) {
  const shell = useShell();
  const tab = shell.activeTab;
  const canBack = tab !== null && tab.historyIndex > 0;
  const canForward = tab !== null && tab.historyIndex < tab.history.length - 1;
  const count = shell.workspace.tabs.length;
  return (
    <nav className="mobile-bottom-bar" aria-label={t('Barra inferior')}>
      <button type="button" className="mobile-btn" aria-label={t('Atrás')} disabled={!canBack} onClick={() => shell.dispatch({ type: 'back' })}>
        <Icon name="arrow-left" size={22} />
      </button>
      <button type="button" className="mobile-btn" aria-label={t('Adelante')} disabled={!canForward} onClick={() => shell.dispatch({ type: 'forward' })}>
        <Icon name="arrow-right" size={22} />
      </button>
      <button type="button" className="mobile-btn" aria-label={t('Nota nueva')} onClick={() => void shell.createNote('')}>
        <Icon name="plus" size={22} />
      </button>
      <button type="button" className="mobile-btn" aria-label={t('Pestañas abiertas: {count}', { count })} onClick={p.onOpenTabs}>
        <span className="mobile-tab-count">{count}</span>
      </button>
      <button type="button" className="mobile-btn" aria-label={t('Acciones')} onClick={p.onActions}>
        <Icon name="menu" size={22} />
      </button>
    </nav>
  );
}
