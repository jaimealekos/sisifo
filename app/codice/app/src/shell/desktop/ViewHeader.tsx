// Cabecera de vista.
import { useState } from 'react';
import { IconButton, Menu, type MenuItem } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { SYNC_VIEW_PATH, SYNC_VIEW_TITLE } from '../views/sync/sync-model.ts';
import { t } from '../../i18n/index.ts';

export function ViewHeader() {
  const shell = useShell();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const path = shell.activePath;
  const tab = shell.activeTab;
  const syncView = path === SYNC_VIEW_PATH;
  const mode = tab?.mode ?? 'edit';
  const canBack = tab !== null && tab.historyIndex > 0;
  const canForward = tab !== null && tab.historyIndex < tab.history.length - 1;

  const items: MenuItem[] = [
    { id: 'history', label: t('Historial de versiones'), icon: 'rotate-ccw-clock' },
    { id: 'copy', label: t('Copiar ruta'), icon: 'copy' },
    { id: 'delete', label: t('Eliminar nota…'), icon: 'trash', danger: true, separatorBefore: true },
  ];
  if (path !== null && !syncView && shell.platform.revealInSystem !== undefined) {
    items.splice(2, 0, {
      id: 'reveal',
      label: t('Mostrar en el Explorador de Windows'),
      icon: 'folder-open',
    });
  }

  if (shell.canExportPdf) {
    items.splice(1, 0, { id: 'export-pdf', label: t('Exportar a PDF'), icon: 'file-down' });
  }

  const segments = path === null || syncView ? [] : path.split('/');

  return (
    <div className="view-header">
      <IconButton icon="arrow-left" label={t('Atrás (Alt+←)')} disabled={!canBack} onClick={() => shell.dispatch({ type: 'back' })} />
      <IconButton
        icon="arrow-right"
        label={t('Adelante (Alt+→)')}
        disabled={!canForward}
        onClick={() => shell.dispatch({ type: 'forward' })}
      />
      <div className="view-path" title={syncView ? t(SYNC_VIEW_TITLE) : path ?? ''}>
        {syncView ? (
          <span className="view-path-name">{t(SYNC_VIEW_TITLE)}</span>
        ) : (
          segments.map((segment, index) => (
            <span key={`${segment}-${index}`} className={index === segments.length - 1 ? 'view-path-name' : 'view-path-dir'}>
              {index > 0 ? <span className="view-path-sep">/</span> : null}
              {segment.replace(/\.md$/i, '')}
            </span>
          ))
        )}
      </div>
      <div className="view-header-actions">
        {syncView ? null : (
          <>
            <IconButton
              icon={mode === 'edit' ? 'book-open' : 'pencil'}
              label={
                mode === 'edit' ? t('Cambiar a lectura (Ctrl+E)') : t('Cambiar a edición (Ctrl+E)')
              }
              onClick={() => {
                if (tab !== null) shell.dispatch({ type: 'set-mode', tabId: tab.id, mode: mode === 'edit' ? 'read' : 'edit' });
              }}
            />
            <IconButton
              icon="ellipsis-vertical"
              label={t('Más opciones')}
              onClick={(event) => {
                const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                setMenu({ x: rect.left, y: rect.bottom });
              }}
            />
          </>
        )}
      </div>
      {menu !== null ? (
        <Menu
          items={items}
          anchor={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          onSelect={(id) => {
            if (id === 'history') shell.openHistory();
            else if (id === 'copy' && path !== null) {
              const copied = navigator.clipboard?.writeText(path);
              if (copied !== undefined) {
                void copied.catch(() => shell.notify(t('No se ha podido copiar al portapapeles'), 'error'));
              }
            }
            else if (id === 'export-pdf') void shell.exportPdf();
            else if (id === 'reveal' && path !== null) void shell.platform.revealInSystem?.(shell.host, path);
            else if (id === 'delete' && path !== null) shell.requestDelete(path);
          }}
        />
      ) : null}
    </div>
  );
}
