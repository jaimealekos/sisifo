// Barra de pestañas.
import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Icon, IconButton, Menu, type MenuItem } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { SYNC_VIEW_PATH, SYNC_VIEW_TITLE } from '../views/sync/sync-model.ts';
import { WindowControls } from './WindowControls.tsx';
import { t } from '../../i18n/index.ts';

function tabTitle(path: string | null): string {
  if (path === null) return t('Nueva pestaña');
  if (path === SYNC_VIEW_PATH) return t(SYNC_VIEW_TITLE);
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

export function TabBar() {
  const shell = useShell();
  const [menu, setMenu] = useState<{ tabId: string; at: { x: number; y: number } } | null>(null);
  const drag = useRef<string | null>(null);

  const items = (tabId: string): MenuItem[] => [
    { id: 'close', label: t('Cerrar'), icon: 'x', shortcut: 'Ctrl+W' },
    { id: 'close-others', label: t('Cerrar las demás') },
    {
      id: 'pin',
      label:
        shell.workspace.tabs.find((tab) => tab.id === tabId)?.pinned === true ? t('Desfijar') : t('Fijar'),
      icon: 'pin',
    },
    { id: 'reopen', label: t('Reabrir pestaña cerrada'), icon: 'rotate-ccw', shortcut: t('Ctrl+Mayús+T'), separatorBefore: true, disabled: shell.workspace.closedTabs.length === 0 },
  ];

  return (
    <div className="tab-bar">
      <div className="tab-strip" role="tablist" aria-label={t('Pestañas')}>
        {shell.workspace.tabs.map((tab) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={tab.id === shell.workspace.activeTabId}
            className={`tab${tab.id === shell.workspace.activeTabId ? ' is-active' : ''}${tab.pinned ? ' is-pinned' : ''}`}
            title={tabTitle(tab.path)}
            draggable
            onClick={() => shell.dispatch({ type: 'activate', tabId: tab.id })}
            onAuxClick={(event: ReactMouseEvent) => {
              if (event.button === 1) shell.dispatch({ type: 'close', tabId: tab.id });
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ tabId: tab.id, at: { x: event.clientX, y: event.clientY } });
            }}
            onDragStart={() => {
              drag.current = tab.id;
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (drag.current !== null && drag.current !== tab.id) {
                const index = shell.workspace.tabs.findIndex((entry) => entry.id === tab.id);
                shell.dispatch({ type: 'move', tabId: drag.current, toIndex: index });
              }
              drag.current = null;
            }}
          >
            {tab.pinned ? <Icon name="pin" size={14} className="tab-pin" /> : null}
            <span className="tab-title">{tabTitle(tab.path)}</span>
            <button
              type="button"
              className="tab-close"
              aria-label={t('Cerrar {title}', { title: tabTitle(tab.path) })}
              onClick={(event) => {
                event.stopPropagation();
                shell.dispatch({ type: 'close', tabId: tab.id });
              }}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
      <IconButton icon="plus" label={t('Pestaña nueva (Ctrl+T)')} onClick={() => shell.dispatch({ type: 'new-tab' })} />
      <div className="tab-spacer" />
      <IconButton
        icon="chevron-down"
        label={t('Lista de pestañas')}
        onClick={(event) => {
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ tabId: shell.workspace.activeTabId ?? '', at: { x: rect.left, y: rect.bottom } });
        }}
      />
      <IconButton
        icon="panel-right"
        label={t('Mostrar barra lateral derecha')}
        active={shell.workspace.rightOpen}
        onClick={() => shell.dispatch({ type: 'toggle-right' })}
      />
      {shell.platform.window !== undefined ? <WindowControls window={shell.platform.window} /> : null}
      {menu !== null ? (
        <Menu
          items={items(menu.tabId)}
          anchor={menu.at}
          onClose={() => setMenu(null)}
          onSelect={(id) => {
            if (id === 'close') shell.dispatch({ type: 'close', tabId: menu.tabId });
            else if (id === 'close-others') shell.dispatch({ type: 'close-others', tabId: menu.tabId });
            else if (id === 'pin') shell.dispatch({ type: 'toggle-pin', tabId: menu.tabId });
            else if (id === 'reopen') shell.dispatch({ type: 'reopen' });
          }}
        />
      ) : null}
    </div>
  );
}
